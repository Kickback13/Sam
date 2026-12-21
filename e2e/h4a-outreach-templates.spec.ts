import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";

const BASE = `/w/${E2E_REALTY}`;
const WS = `(select id from public.workspaces where slug = $1)`;
const NAME = "E2E owner letter";

async function clean() {
  await sql(
    `delete from public.outreach_templates where workspace_id = ${WS} and name like 'E2E %'`,
    [E2E_REALTY],
  );
}

test.beforeAll(clean);
test.afterAll(clean);

test("templates: add, pick in Letters, edit, archive; AI improve shows Not connected (ADR-062)", async ({
  page,
}) => {
  await signIn(page);
  await goto(page, `${BASE}/outreach/templates`);
  await expect(
    page
      .getByRole("navigation", { name: "Outreach" })
      .getByRole("link", { name: "Templates", exact: true }),
  ).toHaveAttribute("aria-current", "page");

  // Add a letter template.
  await page.getByTestId("template-new").click();
  const form = page.getByTestId("template-form");
  // No Anthropic key in tests: AI improve is labeled, not faked.
  await expect(form.getByTestId("template-ai-off")).toContainText("Not connected");
  await form.getByLabel("Name").fill(NAME);
  await form.getByLabel("Channel").selectOption("letter");
  await expect(form.getByLabel("Subject")).toHaveCount(0);
  await form
    .getByTestId("template-body")
    .fill("Dear {first_name},\n\nWould you consider an offer?");
  await form.getByTestId("template-save").click();
  await expect(page.getByText("Template added")).toBeVisible();
  const row = page.getByTestId("template-row").filter({ hasText: NAME });
  await expect(row).toContainText("Letter");

  // Text templates are held to 1,600 characters.
  await page.getByTestId("template-new").click();
  await form.getByLabel("Channel").selectOption("sms");
  await expect(form.getByTestId("template-body")).toHaveAttribute("maxlength", "1600");
  await form.getByRole("button", { name: "Cancel" }).click();

  // Pick it in Letters: it fills the letter and names the draft.
  await goto(page, `${BASE}/outreach/letters`);
  await page.getByTestId("letter-template").selectOption({ label: NAME });
  await expect(page.getByTestId("letter-body")).toHaveValue(
    "Dear {first_name},\n\nWould you consider an offer?",
  );
  await expect(page.getByLabel("Name this letter")).toHaveValue(NAME);

  // Edit, then archive: archived templates leave the picker but stay listed.
  await goto(page, `${BASE}/outreach/templates`);
  await row.getByRole("button", { name: `Edit ${NAME}` }).click();
  await expect(form.getByLabel("Channel")).toBeDisabled();
  await form.getByTestId("template-body").fill("Dear {first_name},\n\nA short note.");
  await form.getByTestId("template-save").click();
  await expect(page.getByText("Template saved")).toBeVisible();
  await expect(row).toContainText("A short note.");
  await row.getByRole("button", { name: `Archive ${NAME}` }).click();
  await expect(page.getByText("Template archived")).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: /Show archived/ }).click();
  await expect(page.getByTestId("template-row").filter({ hasText: NAME })).toBeVisible();

  await goto(page, `${BASE}/outreach/letters`);
  await expect(page.getByTestId("letter-template")).toHaveCount(0);
});
