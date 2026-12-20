import { createHmac } from "node:crypto";

import { expect, test, type APIRequestContext } from "@playwright/test";

import { E2E_AZH_SLUG } from "./azh-helpers";
import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;
const TWILIO_TOKEN = "e2e-twilio-auth-token"; // matches playwright.config.ts (test-only)
const AZH_EL_SECRET = "e2e-azh-elevenlabs-secret"; // AZH's own webhook secret (test-only)
const AZH_AGENT = "sip:azh-agent@sip.example.test";
const CALLER = "+17605550621";

test.describe.configure({ mode: "serial" });

async function twilio(
  request: APIRequestContext,
  baseURL: string,
  path: string,
  params: Record<string, string>,
) {
  const data =
    `${baseURL}${path}` +
    Object.keys(params)
      .sort()
      .map((k) => k + params[k])
      .join("");
  const signature = createHmac("sha1", TWILIO_TOKEN).update(data).digest("base64");
  return request.post(path, { form: params, headers: { "X-Twilio-Signature": signature } });
}

test("AZH receptionist: its own line, its own AI agent, calls filed in AZH (ADR-052)", async ({
  page,
  request,
  baseURL,
}) => {
  for (const t of [
    "receptionist_calls",
    "receptionist_routes",
    "receptionist_settings",
    "receptionist_tokens",
  ])
    await sql(`delete from public.${t} where workspace_id = ${WS}`, [E2E_AZH_SLUG]);
  for (const slug of [E2E_AZH_SLUG, E2E_REALTY])
    await sql(`delete from public.contacts where workspace_id = ${WS} and $2 = any (phone_keys)`, [
      slug,
      CALLER,
    ]);

  // The AZH menu has the receptionist.
  await signIn(page);
  await goto(page, `/w/${E2E_AZH_SLUG}/today`);
  await expect(page.getByRole("link", { name: "Receptionist" }).first()).toBeVisible();
  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist?tab=setup`);
  await expect(page.getByRole("heading", { level: 1, name: "Receptionist" })).toBeVisible();

  await page.getByTestId("receptionist-create-token").click();
  const voiceUrl =
    (await page.getByTestId("receptionist-urls").locator("code").first().textContent()) ?? "";
  const token = voiceUrl.match(/twilio\/([0-9a-f]+)\/voice$/)?.[1] ?? "";
  expect(token).toMatch(/^[0-9a-f]{48}$/);

  // Only a SIP address is accepted for the agent.
  const form = page.getByTestId("receptionist-settings");
  await page.getByTestId("receptionist-enabled").check();
  await form.getByLabel("AI agent address (optional)").fill("https://not-a-sip.example.test");
  await page.getByTestId("receptionist-save").click();
  await expect(form.getByText("Paste the SIP address from ElevenLabs")).toBeVisible();
  await form.getByLabel("AI agent address (optional)").fill(AZH_AGENT);
  await page.getByTestId("receptionist-save").click();
  await expectToast(page, "Receptionist settings saved");
  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist?tab=setup`);
  await expect(page.getByTestId("receptionist-status")).toContainText(
    "This business's own AI agent",
  );

  // A call to AZH's number with nobody to ring goes straight to AZH's own agent.
  const base = `/api/receptionist/twilio/${token}`;
  const voice = await twilio(request, baseURL!, `${base}/voice`, {
    CallSid: "CA-E2E-AZH-1",
    From: CALLER,
    To: "+19155550000",
  });
  expect(voice.status()).toBe(200);
  expect(await voice.text()).toContain(`<Sip>${AZH_AGENT}</Sip>`);

  // AZH's agent posts to AZH's own webhook, signed with AZH's own secret.
  const body = JSON.stringify({
    type: "post_call_transcription",
    data: {
      conversation_id: "conv_e2e_azh",
      transcript: [
        { role: "agent", message: "Thanks for calling AZH Builders.", time_in_call_secs: 0 },
        { role: "user", message: "I need a quote to frame an ADU", time_in_call_secs: 4 },
      ],
      metadata: {
        call_duration_secs: 52,
        main_language: "en",
        phone_call: {
          external_number: CALLER,
          agent_number: "+19155550000",
          call_sid: "CA-E2E-AZH-1",
        },
      },
      analysis: {
        transcript_summary: "Homeowner wants a quote to frame an ADU.",
        data_collection_results: { caller_name: { value: "Adu Asker" } },
      },
    },
  });
  const t = Math.floor(Date.now() / 1000).toString();
  const v0 = createHmac("sha256", AZH_EL_SECRET).update(`${t}.${body}`).digest("hex");
  const el = await request.post(`/api/receptionist/elevenlabs/${token}`, {
    data: body,
    headers: { "Content-Type": "application/json", "ElevenLabs-Signature": `t=${t},v0=${v0}` },
  });
  expect(el.status()).toBe(200);

  // Filed in AZH, never in Housing4All.
  const [azh] = await sql<{ calls: string; first_name: string }>(
    `select (select count(*) from public.receptionist_calls k where k.workspace_id = ${WS} and k.from_number = $2)::text as calls,
       (select c.first_name from public.contacts c where c.workspace_id = ${WS} and $2 = any (c.phone_keys) limit 1) as first_name`,
    [E2E_AZH_SLUG, CALLER],
  );
  expect(azh).toMatchObject({ calls: "1", first_name: "Adu" });
  const [realty] = await sql<{ n: string }>(
    `select count(*)::text as n from public.contacts where workspace_id = ${WS} and $2 = any (phone_keys)`,
    [E2E_REALTY, CALLER],
  );
  expect(realty.n).toBe("0");

  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist`);
  await expect(page.getByTestId("call").first()).toContainText("Adu Asker");

  // Setup fits a phone screen.
  await page.setViewportSize({ width: 390, height: 844 });
  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist?tab=setup`);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Forwarded line: the phone company rang people first, so the AI answers right away (ADR-055)", async ({
  page,
  request,
  baseURL,
}) => {
  await sql(`delete from public.receptionist_tokens where workspace_id = ${WS}`, [E2E_AZH_SLUG]);
  await sql(`delete from public.receptionist_routes where workspace_id = ${WS}`, [E2E_AZH_SLUG]);
  // A person to ring first (test-only number).
  await sql(
    `insert into public.receptionist_routes (workspace_id, name, forward_to, is_default) values (${WS}, 'Office', '+16195550142', true)`,
    [E2E_AZH_SLUG],
  );

  await signIn(page);
  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist?tab=setup`);
  await page.getByTestId("receptionist-create-token").click();
  const voiceUrl =
    (await page.getByTestId("receptionist-urls").locator("code").first().textContent()) ?? "";
  const base = `/api/receptionist/twilio/${voiceUrl.match(/twilio\/([0-9a-f]+)\/voice$/)?.[1]}`;
  const call = async (sid: string, extra: Record<string, string> = {}) => {
    const r = await twilio(request, baseURL!, `${base}/voice`, {
      CallSid: sid,
      From: CALLER,
      To: "+19155550000",
      ...extra,
    });
    expect(r.status()).toBe(200);
    return r.text();
  };

  // Default: the app rings the office first.
  expect(await call("CA-E2E-FWD-1")).toContain("<Number>+16195550142</Number>");
  // Twilio says the call was forwarded: no second ring, straight to the AI.
  expect(await call("CA-E2E-FWD-2", { ForwardedFrom: "+16195550199" })).toContain(
    `<Sip>${AZH_AGENT}</Sip>`,
  );
  // "The phone company rings our staff first": every call goes straight to the AI.
  await page.getByTestId("receptionist-ai-first").check();
  await page.getByTestId("receptionist-save").click();
  await expectToast(page, "Receptionist settings saved");
  const voice = await call("CA-E2E-FWD-4");
  expect(voice).toContain(`<Sip>${AZH_AGENT}</Sip>`);
  expect(voice).not.toContain("<Number>");

  await sql(`delete from public.receptionist_routes where workspace_id = ${WS}`, [E2E_AZH_SLUG]);
  await sql(
    `update public.receptionist_settings set ring_first = true where workspace_id = ${WS}`,
    [E2E_AZH_SLUG],
  );
});
