import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";
import { startTwilioSmsMock, type TwilioSmsMock } from "./twilio-sms-mock";

const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "e2e-broadcast";
const NUMBERS = ["+16195550471", "+16195550472", "+16195550473"];

let mock: TwilioSmsMock;
let inWindow = false;

async function clean() {
  await sql(`delete from public.sms_messages where workspace_id = ${WS} and to_number = any($2)`, [
    E2E_REALTY,
    NUMBERS,
  ]);
  await sql(`delete from public.contacts where workspace_id = ${WS} and $2 = any(tags)`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(`delete from public.sms_settings where workspace_id = ${WS}`, [E2E_REALTY]);
}

test.beforeAll(async () => {
  mock = await startTwilioSmsMock();
  await clean();
  await sql(
    `insert into public.sms_settings (workspace_id, enabled, from_number) values (${WS}, true, '+16195550199')`,
    [E2E_REALTY],
  );
  await sql(
    `insert into public.contacts (workspace_id, first_name, tags, phones, sms_consent, sms_consent_at, sms_consent_source, dnc)
     values (${WS}, 'Wanda', $2, '[{"value": "(619) 555-0471", "type": "mobile", "is_primary": true}]', 'written', now(), 'E2E signed form', false),
            (${WS}, 'Ezra', $2, '[{"value": "(619) 555-0472", "type": "mobile", "is_primary": true}]', 'express', now(), 'E2E verbal', false),
            (${WS}, 'Dina', $2, '[{"value": "(619) 555-0473", "type": "mobile", "is_primary": true}]', 'written', now(), 'E2E signed form', true)`,
    [E2E_REALTY, [TAG]],
  );
  // Texting hours are real (8am–9pm) and only US zones are allowed: use one where it's
  // daytime now. Between about 7:00 and 13:00 UTC none is, and only the check runs.
  const [zone] = await sql<{ z: string | null }>(
    `select (select z from unnest(array['America/New_York','America/Chicago','America/Denver',
       'America/Los_Angeles','America/Anchorage','Pacific/Honolulu']) z
       where extract(hour from now() at time zone z) between 8 and 20 limit 1) as z`,
  );
  inWindow = Boolean(zone.z);
  await sql(
    `insert into public.outreach_settings (workspace_id, time_zone) values (${WS}, $2)
     on conflict (workspace_id) do update set time_zone = excluded.time_zone, sms_send_from = 8, sms_send_until = 21`,
    [E2E_REALTY, zone.z ?? "America/Los_Angeles"],
  );
});

test.afterAll(async () => {
  await clean();
  await sql(
    `update public.outreach_settings set time_zone = 'America/Los_Angeles' where workspace_id = ${WS}`,
    [E2E_REALTY],
  );
  await new Promise((r) => mock.server.close(r));
});

test("text broadcast: written consent only, skips DNC, adds STOP line, sends through the gates (ADR-063)", async ({
  page,
}) => {
  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/outreach/broadcast`);
  await page.getByTestId("broadcast-body").fill("Open house Saturday at 10. {my_name}");
  await expect(page.getByTestId("broadcast-final")).toContainText("Reply STOP to opt out.");
  await page.getByTestId("broadcast-tags").fill(TAG);
  await page.getByTestId("broadcast-check").click();
  const preview = page.getByTestId("broadcast-preview");
  const reasons = page.getByTestId("broadcast-reasons");
  await expect(reasons).toContainText("Marked do-not-contact: 1");
  await expect(reasons).toContainText(/written/i);
  if (!inWindow) {
    await expect(preview).toContainText("0 will get it");
    return;
  }
  await expect(preview).toContainText("1 will get it · 3 matched · 2 skipped");

  page.once("dialog", (d) => void d.accept());
  await page.getByTestId("broadcast-send").click();
  await expect(page.getByTestId("broadcast-result")).toContainText("1 sent · 0 failed");
  const out = mock.sent.filter((m) => NUMBERS.includes(m.to));
  expect(out).toHaveLength(1);
  expect(out[0].to).toBe("+16195550471");
  expect(out[0].body).toMatch(/Open house Saturday at 10\. .+\n\nReply STOP to opt out\.$/);
  const [row] = await sql<{ status: string }>(
    `select status from public.sms_messages where workspace_id = ${WS} and to_number = '+16195550471'`,
    [E2E_REALTY],
  );
  expect(row.status).toBe("sent");
});
