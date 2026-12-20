import { expect, test } from "@playwright/test";

import { E2E_AZH_SLUG } from "./azh-helpers";
import { sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";
import { startTwilioSmsMock, type TwilioSmsMock } from "./twilio-sms-mock";

const WS = `(select id from public.workspaces where slug = $1)`;
const TO = "+16195550731";
let mock: TwilioSmsMock;

test.beforeAll(async () => {
  mock = await startTwilioSmsMock();
  await sql(`delete from public.receptionist_digest_settings where workspace_id = ${WS}`, [
    E2E_AZH_SLUG,
  ]);
  await sql(
    `delete from public.receptionist_calls where workspace_id = ${WS} and provider_call_id like 'e2e-digest-%'`,
    [E2E_AZH_SLUG],
  );
  await sql(
    `insert into public.sms_settings (workspace_id, enabled, from_number) values (${WS}, true, '+19155550199')
     on conflict (workspace_id) do update set from_number = coalesce(public.sms_settings.from_number, excluded.from_number)`,
    [E2E_AZH_SLUG],
  );
  // Yesterday (Pacific), mid-day: one AI-answered call about a leak.
  await sql(
    `insert into public.receptionist_calls (workspace_id, provider, provider_call_id, from_number, outcome, caller_name, summary, started_at)
     values (${WS}, 'twilio', 'e2e-digest-1', '+17605550622', 'answered_by_ai', 'Dana Digest',
             'Water leak under the kitchen sink, wants someone out ASAP.',
             ((now() at time zone 'America/Los_Angeles')::date - 1 + time '12:00') at time zone 'America/Los_Angeles')`,
    [E2E_AZH_SLUG],
  );
});

test.afterAll(async () => {
  await sql(
    `delete from public.receptionist_calls where workspace_id = ${WS} and provider_call_id like 'e2e-digest-%'`,
    [E2E_AZH_SLUG],
  );
  await sql(`delete from public.receptionist_digest_settings where workspace_id = ${WS}`, [
    E2E_AZH_SLUG,
  ]);
  await new Promise((r) => mock.server.close(r));
});

test("Morning summary: an admin sets who gets it, makes the schedule key and sends a test (ADR-056)", async ({
  page,
}) => {
  await signIn(page);
  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist?tab=setup`);
  const card = page.getByTestId("receptionist-digest");
  await expect(card.getByRole("heading", { name: "Morning summary" })).toBeVisible();
  await expect(card.getByText("Off", { exact: true })).toBeVisible();

  // A bad number is refused.
  await page.getByTestId("digest-sms").fill("12345");
  await page.getByTestId("digest-save").click();
  await expect(card.getByText(/Use US numbers/)).toBeVisible();

  await page.getByTestId("digest-enabled").check();
  await page.getByTestId("digest-sms").fill("(619) 555-0731");
  await page.getByTestId("digest-empty-send").check();
  await page.getByTestId("digest-save").click();
  await expectToast(page, "Morning summary saved");
  const [row] = await sql<{ enabled: boolean; sms_recipients: string[]; send_when_empty: boolean }>(
    `select enabled, sms_recipients, send_when_empty from public.receptionist_digest_settings where workspace_id = ${WS}`,
    [E2E_AZH_SLUG],
  );
  expect(row).toEqual({ enabled: true, sms_recipients: [TO], send_when_empty: true });

  // The schedule key is shown once; only its hash is stored.
  await page.getByTestId("digest-create-key").click();
  const key = (await page.getByTestId("digest-key").textContent()) ?? "";
  expect(key).toMatch(/^[0-9a-f]{48}$/);
  const [stored] = await sql<{ ok: boolean }>(
    `select key_hash = encode(extensions.digest($2::text, 'sha256'), 'hex') as ok
       from public.receptionist_digest_settings where workspace_id = ${WS}`,
    [E2E_AZH_SLUG, key],
  );
  expect(stored.ok).toBe(true);

  // Test send goes to the saved number (through the local Twilio mock).
  const before = mock.sent.length;
  await page.getByTestId("digest-test").click();
  await expectToast(page, /Test sent \(1 call from yesterday\)/);
  const text = mock.sent.slice(before);
  expect(text).toHaveLength(1);
  expect(text[0].to).toBe(TO);
  expect(text[0].body).toContain("[TEST]");
  expect(text[0].body).toContain("Dana Digest");
  expect(text[0].body).toContain("URGENT?");
});
