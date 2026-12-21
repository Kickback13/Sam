import { expect, test, type Page } from "@playwright/test";

import { LOOPNET_DIGEST } from "../src/features/h4a/email/fixtures/placeholder-emails";
import { E2E_REALTY, resetDealFinder, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";
import { startTwilioSmsMock, type TwilioSmsMock } from "./twilio-sms-mock";

const BASE = `/w/${E2E_REALTY}`;
const WS = `(select id from public.workspaces where slug = $1)`;
const MY_PHONE = "+15593490869"; // Michael's test number; the app only ever reaches the local mock

let mock: TwilioSmsMock;

async function clean() {
  for (const t of ["h4a_alert_texts", "h4a_alert_text_prefs", "sms_settings"])
    await sql(`delete from public.${t} where workspace_id = ${WS}`, [E2E_REALTY]);
  await resetDealFinder();
}

test.beforeAll(async () => {
  mock = await startTwilioSmsMock();
  await clean();
});
test.afterAll(async () => {
  await clean();
  await new Promise((r) => mock.server.close(r));
});

async function saveBuyBox(page: Page) {
  await goto(page, `${BASE}/settings/buy-box`);
  await page.locator("#bb-zips").fill("92104, 92116");
  await page.locator("#bb-units_min").fill("10");
  await page.locator("#bb-max_price_per_unit").fill("250000");
  await page.getByTestId("save-buy-box").click();
  await expectToast(page, /Buy box saved/);
}

test("deal alert texts: each person opts in, one text per batch (H3, ADR-059)", async ({
  page,
}) => {
  await signIn(page);
  await saveBuyBox(page);

  // No texting number yet: the card says why nothing will be sent.
  await goto(page, `${BASE}/alerts`);
  const card = page.getByTestId("alert-text-prefs");
  await expect(card).toContainText("Off");
  await expect(page.getByTestId("alert-text-off")).toContainText("No texting number");

  // Turning it on needs a number and the consent tick.
  await page.getByTestId("alert-text-enabled").check();
  await page.getByTestId("alert-text-save").click();
  await expectToast(page, "Check the highlighted fields");
  await expect(card).toContainText("Add your mobile number");
  await page.getByTestId("alert-text-phone").fill("(559) 349-0869");
  await page.getByTestId("alert-text-quiet").uncheck(); // the test may run at night
  await page.getByTestId("alert-text-save").click();
  await expect(card).toContainText("Tick the box to agree");
  await page.getByTestId("alert-text-consent").check();
  await page.getByTestId("alert-text-save").click();
  await expectToast(page, "Alert texts on");
  await expect(card).toContainText("On for you");

  const [pref] = await sql<{ phone: string; consent: boolean }>(
    `select phone, consent_at is not null as consent from public.h4a_alert_text_prefs where workspace_id = ${WS}`,
    [E2E_REALTY],
  );
  expect(pref).toEqual({ phone: MY_PHONE, consent: true });

  // Add a texting number (Settings → Texting), then a two-listing email arrives.
  await sql(
    `insert into public.sms_settings (workspace_id, enabled, from_number) values (${WS}, false, '+19412190121')`,
    [E2E_REALTY],
  );
  await goto(page, `${BASE}/alerts`);
  await expect(page.getByTestId("alert-text-off")).toHaveCount(0);

  await goto(page, `${BASE}/deal-finder/paste`);
  await page.locator("#paste-from").fill(LOOPNET_DIGEST.from!);
  await page.locator("#paste-subject").fill(LOOPNET_DIGEST.subject!);
  await page.locator("#paste-body").fill(LOOPNET_DIGEST.text!);
  await page.getByTestId("run-parser").click();
  await expect(page.getByTestId("paste-result")).toContainText("Listing 1: added");

  // One summary text, not one per listing.
  await expect.poll(() => mock.sent.length).toBe(1);
  const text = mock.sent[0];
  expect(text.to).toBe(MY_PHONE);
  expect(text.from).toBe("+19412190121");
  expect(text.body).toMatch(/^Housing4All: 2 new matches: /);
  expect(text.body).toContain("3100 Sample Ave");
  expect(text.body).toMatch(/Reply STOP to opt out\.$/);

  await goto(page, `${BASE}/alerts`);
  await expect(page.getByTestId("alert-row")).toHaveCount(2);
  await expect(page.getByTestId("alert-text-last")).toContainText("Last text sent");

  // Switch it off: the next batch sends nothing.
  await page.getByTestId("alert-text-enabled").uncheck();
  await page.getByTestId("alert-text-save").click();
  await expectToast(page, "Alert texts off");
  const [{ n }] = await sql<{ n: string }>(
    `select count(*) as n from public.h4a_alert_texts where workspace_id = ${WS} and status = 'sent'`,
    [E2E_REALTY],
  );
  expect(Number(n)).toBe(1);
});
