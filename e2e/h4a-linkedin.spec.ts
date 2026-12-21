import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "e2e-linkedin";
let contactId = "";
let dncId = "";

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
}

test.beforeAll(async () => {
  await clean();
  const rows = await sql<{ id: string; dnc: boolean }>(
    `insert into public.contacts (workspace_id, first_name, last_name, tags, dnc)
     values (${WS}, 'Lynn', 'Linked', $2, false), (${WS}, 'Dex', 'Donotcontact', $2, true)
     returning id, dnc`,
    [E2E_REALTY, [TAG]],
  );
  contactId = rows.find((r) => !r.dnc)!.id;
  dncId = rows.find((r) => r.dnc)!.id;
});
test.afterAll(clean);

test("LinkedIn drafts: write, check the limit, copy, find, log (ADR-061)", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page);

  await goto(page, `/w/${E2E_REALTY}/people/${dncId}`);
  await expect(page.getByTestId("contact-linkedin")).toContainText("do-not-contact");
  await expect(page.getByTestId("linkedin-text")).toHaveCount(0);

  await goto(page, `/w/${E2E_REALTY}/people/${contactId}`);
  const card = page.getByTestId("contact-linkedin");
  const text = page.getByTestId("linkedin-text");
  await expect(text).toHaveValue(/^Hi Lynn, I'm .+ with Housing4All in San Diego\./);
  await expect(page.getByTestId("linkedin-find")).toHaveAttribute(
    "href",
    "https://www.linkedin.com/search/results/people/?keywords=Lynn%20Linked",
  );

  // Over LinkedIn's 300-character connection-note limit: can't copy or log.
  await text.fill("x".repeat(310));
  await expect(page.getByTestId("linkedin-count")).toContainText("10 too many for LinkedIn");
  await expect(page.getByTestId("linkedin-copy")).toBeDisabled();
  await expect(page.getByTestId("linkedin-log")).toBeDisabled();

  // A longer message is fine.
  await page.getByTestId("linkedin-kind-message").click();
  await expect(text).toHaveValue(/^Hi Lynn,\n\nI'm .+ with Housing4All/);
  await page.getByTestId("linkedin-copy").click();
  await expectToast(page, "Copied. Paste it on LinkedIn.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/^Hi Lynn,/);

  await page.getByTestId("linkedin-log").click();
  await expectToast(page, "Logged on the timeline");
  await expect(card).toBeVisible();
  const [row] = await sql<{ body: string; channel: string }>(
    `select body, metadata ->> 'channel' as channel from public.activities
      where workspace_id = ${WS} and subject_type = 'contact' and subject_id = $2`,
    [E2E_REALTY, contactId],
  );
  expect(row.channel).toBe("linkedin");
  expect(row.body).toMatch(/^LinkedIn message sent:\nHi Lynn,/);
  await expect(page.getByText("LinkedIn message sent:").first()).toBeVisible();
});
