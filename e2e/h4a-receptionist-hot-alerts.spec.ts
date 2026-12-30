import { createHmac } from "node:crypto";

import { expect, test, type APIRequestContext } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";
import { startTwilioSmsMock, type TwilioSmsMock } from "./twilio-sms-mock";

/**
 * Hot-call team text (ADR-082): an admin turns it on; the AI's signed report about an
 * urgent call texts the team's number (a local Twilio stand-in, never Twilio) once; an
 * ordinary call texts nobody. Local database only.
 */
const WS = `(select id from public.workspaces where slug = $1)`;
const EL_SECRET = "e2e-elevenlabs-secret"; // matches playwright.config.ts (test-only)
const TEAM = "+16195550741";
const CALLER = "+16195550742";
let mock: TwilioSmsMock;
let hadDigestRow = false;
/** The texting settings before the test, put back afterwards (other specs expect them). */
let smsBefore: { enabled: boolean; from_number: string | null } | null = null;

test.describe.configure({ mode: "serial" });

async function elevenLabs(request: APIRequestContext, path: string, payload: unknown) {
  const body = JSON.stringify(payload);
  const t = Math.floor(Date.now() / 1000).toString();
  const v0 = createHmac("sha256", EL_SECRET).update(`${t}.${body}`).digest("hex");
  return request.post(path, {
    data: body,
    headers: { "Content-Type": "application/json", "ElevenLabs-Signature": `t=${t},v0=${v0}` },
  });
}

const report = (id: string, summary: string, said: string) => ({
  type: "post_call_transcription",
  data: {
    conversation_id: id,
    transcript: [
      { role: "agent", message: "Housing4All, how can I help?", time_in_call_secs: 0 },
      { role: "user", message: said, time_in_call_secs: 3 },
    ],
    metadata: {
      call_duration_secs: 70,
      main_language: "en",
      phone_call: { external_number: CALLER, agent_number: "+16195550000" },
    },
    analysis: {
      transcript_summary: summary,
      data_collection_results: { caller_name: { value: "Uma Urgent" } },
    },
  },
});

async function cleanCalls() {
  await sql(
    `delete from public.receptionist_calls where workspace_id = ${WS} and provider_call_id like 'conv_e2e_hot%'`,
    [E2E_REALTY],
  );
  await sql(
    `delete from public.tasks where workspace_id = ${WS} and related_type = 'contact' and related_id in (select id from public.contacts where workspace_id = ${WS} and phone_keys @> array[$2])`,
    [E2E_REALTY, CALLER],
  );
  await sql(`delete from public.contacts where workspace_id = ${WS} and phone_keys @> array[$2]`, [
    E2E_REALTY,
    CALLER,
  ]);
}

test.beforeAll(async () => {
  mock = await startTwilioSmsMock();
  await cleanCalls();
  const rows = await sql(
    `select 1 from public.receptionist_digest_settings where workspace_id = ${WS}`,
    [E2E_REALTY],
  );
  hadDigestRow = rows.length > 0;
  await sql(
    `insert into public.receptionist_digest_settings (workspace_id, sms_recipients) values (${WS}, array[$2])
     on conflict (workspace_id) do update set sms_recipients = array[$2]`,
    [E2E_REALTY, TEAM],
  );
  const [sms] = await sql<{ enabled: boolean; from_number: string | null }>(
    `select enabled, from_number from public.sms_settings where workspace_id = ${WS}`,
    [E2E_REALTY],
  );
  smsBefore = sms ?? null;
  await sql(
    `insert into public.sms_settings (workspace_id, enabled, from_number) values (${WS}, true, '+19415550199')
     on conflict (workspace_id) do update set from_number = coalesce(public.sms_settings.from_number, excluded.from_number)`,
    [E2E_REALTY],
  );
});

test.afterAll(async () => {
  await cleanCalls();
  await sql(
    `update public.receptionist_settings set hot_alerts = false where workspace_id = ${WS}`,
    [E2E_REALTY],
  );
  if (hadDigestRow)
    await sql(
      `update public.receptionist_digest_settings set sms_recipients = '{}' where workspace_id = ${WS}`,
      [E2E_REALTY],
    );
  else
    await sql(`delete from public.receptionist_digest_settings where workspace_id = ${WS}`, [
      E2E_REALTY,
    ]);
  if (smsBefore)
    await sql(
      `update public.sms_settings set enabled = $2, from_number = $3 where workspace_id = ${WS}`,
      [E2E_REALTY, smsBefore.enabled, smsBefore.from_number],
    );
  else await sql(`delete from public.sms_settings where workspace_id = ${WS}`, [E2E_REALTY]);
  await new Promise((r) => mock.server.close(r));
});

test("an urgent AI call texts the team once; an ordinary call texts nobody", async ({
  page,
  request,
}) => {
  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/receptionist?tab=setup`);
  page.on("dialog", (d) => void d.accept());
  await page.getByTestId("receptionist-create-token").click();
  const urls = page.getByTestId("receptionist-urls");
  await expect(urls).toBeVisible();
  const elUrl = (await urls.locator("code").allTextContents()).find((u) =>
    u.includes("/api/receptionist/elevenlabs/"),
  );
  const token = elUrl?.match(/elevenlabs\/([0-9a-f]{48})/)?.[1] ?? "";
  expect(token).toMatch(/^[0-9a-f]{48}$/);

  const hot = page.getByTestId("receptionist-hot-alerts");
  await expect(hot).not.toBeChecked();
  await hot.check();
  await page.getByTestId("receptionist-save").click();
  await expectToast(page, "Receptionist settings saved");

  const path = `/api/receptionist/elevenlabs/${token}`;
  const before = mock.sent.length;
  const urgent = report(
    "conv_e2e_hot_1",
    "Tenant says water is flooding the unit right now.",
    "Water is flooding my apartment, please send someone",
  );
  expect((await elevenLabs(request, path, urgent)).status()).toBe(200);
  // The same report again (ElevenLabs retries) does not text twice.
  expect((await elevenLabs(request, path, urgent)).status()).toBe(200);

  const texts = mock.sent.slice(before);
  expect(texts).toHaveLength(1);
  expect(texts[0].to).toBe(TEAM);
  expect(texts[0].body).toContain("Possibly urgent call — Uma Urgent, (619) 555-0742.");
  expect(texts[0].body).toContain(`/w/${E2E_REALTY}/receptionist`);
  expect(texts.some((t) => t.to === CALLER)).toBe(false);

  const [row] = await sql<{ hot_alert_status: string }>(
    `select hot_alert_status from public.receptionist_calls where workspace_id = ${WS} and provider_call_id = 'conv_e2e_hot_1'`,
    [E2E_REALTY],
  );
  expect(row.hot_alert_status).toBe("sent");

  const calm = report("conv_e2e_hot_2", "Asked what the office hours are.", "What are your hours?");
  expect((await elevenLabs(request, path, calm)).status()).toBe(200);
  expect(mock.sent.slice(before)).toHaveLength(1);
});
