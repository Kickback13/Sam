import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, hydrated, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "e2e-review";
const LINK = "https://g.page/r/E2E-REVIEW/review";
let okId = "";
let optOutId = "";

async function clean() {
  await sql(
    `delete from public.activities where workspace_id = ${WS} and subject_type = 'contact'
       and subject_id in (select id from public.contacts where workspace_id = ${WS} and $2 = any(tags))`,
    [E2E_REALTY, TAG],
  );
  await sql(`delete from public.contacts where workspace_id = ${WS} and $2 = any(tags)`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(
    `update public.outreach_settings set google_review_url = null where workspace_id = ${WS}`,
    [E2E_REALTY],
  );
}

test.beforeAll(async () => {
  await clean();
  const rows = await sql<{ id: string; email_opt_out: boolean }>(
    `insert into public.contacts (workspace_id, first_name, last_name, tags, emails, phones, email_opt_out)
     values
       (${WS}, 'Rita', 'Reviewer', $2,
        '[{"value": "rita@example.test", "label": "personal", "is_primary": true}]'::jsonb,
        '[{"value": "+16195550177", "label": "mobile", "type": "mobile", "is_primary": true}]'::jsonb, false),
       (${WS}, 'Uma', 'Unsubscribed', $2,
        '[{"value": "uma@example.test", "label": "personal", "is_primary": true}]'::jsonb, '[]'::jsonb, true)
     returning id, email_opt_out`,
    [E2E_REALTY, [TAG]],
  );
  okId = rows.find((r) => !r.email_opt_out)!.id;
  optOutId = rows.find((r) => r.email_opt_out)!.id;
});
test.afterAll(clean);

test("Google review requests: link in settings, gated email/text, log it (ADR-066)", async ({
  page,
}) => {
  await signIn(page);

  // No link yet: the card points to Settings → Outreach.
  await goto(page, `/w/${E2E_REALTY}/people/${okId}`);
  await expect(page.getByTestId("review-no-link")).toContainText("Settings → Outreach");

  // An admin saves the link; an http link is refused first.
  await goto(page, `/w/${E2E_REALTY}/settings/outreach`);
  await hydrated(page);
  const field = page.getByLabel("Google review link");
  await field.fill("http://g.page/r/nope");
  await page.getByTestId("save-outreach-settings").click();
  await expect(page.getByText("Paste the full https:// link")).toBeVisible();
  await field.fill(LINK);
  await page.getByTestId("save-outreach-settings").click();
  await expectToast(page, /saved/i);

  // Email: filled in for Rita with the link, opens her own email app.
  await goto(page, `/w/${E2E_REALTY}/people/${okId}`);
  const card = page.getByTestId("contact-review");
  await expect(page.getByTestId("review-text")).toHaveValue(
    /^Hi Rita,\n\nThank you for working with Housing4All\./,
  );
  await expect(page.getByTestId("review-text")).toHaveValue(new RegExp(LINK));
  const href = await page.getByTestId("review-open").getAttribute("href");
  expect(href).toMatch(/^mailto:rita%40example\.test\?subject=/);
  expect(decodeURIComponent(href!)).toContain(LINK);

  // Text: no texting consent on file, so it's blocked with the reason and nothing to open.
  await card.getByTestId("review-channel-text").click();
  await expect(page.getByTestId("review-blocked")).toContainText("No SMS consent on file");
  await expect(page.getByTestId("review-open")).toHaveCount(0);
  await expect(page.getByTestId("review-log")).toBeDisabled();

  // Log the email request: it lands on the timeline.
  await card.getByTestId("review-channel-email").click();
  await page.getByTestId("review-log").click();
  await expectToast(page, "Logged on the timeline");
  await expect(page.getByText("Asked for a Google review (email)").first()).toBeVisible();

  // Someone who unsubscribed from email can't be emailed.
  await goto(page, `/w/${E2E_REALTY}/people/${optOutId}`);
  await expect(page.getByTestId("review-blocked")).toContainText("Unsubscribed from email");
  await expect(page.getByTestId("review-copy")).toBeDisabled();
});
