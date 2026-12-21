import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, hydrated, signIn } from "./helpers";

const BASE = `/w/${E2E_REALTY}`;
const WS = `(select id from public.workspaces where slug = $1)`;
const NAME = "E2E owner letter";

async function clean() {
  await sql(
    `delete from public.outreach_templates where workspace_id = ${WS} and name like 'E2E %'`,
    [E2E_REALTY],
  );
  await sql(
    `delete from public.newsletters where workspace_id = ${WS} and subject = 'E2E template pick'`,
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

test("templates are offered in sequence steps (by channel) and newsletters (no merge fields)", async ({
  page,
}) => {
  await sql(
    `insert into public.outreach_templates (workspace_id, name, channel, subject, body) values
       (${WS}, 'E2E email intro', 'email', 'About {company}', 'Hi {first_name}, would you sell?'),
       (${WS}, 'E2E text nudge', 'sms', null, 'Hi {first_name}, following up.'),
       (${WS}, 'E2E market update', 'email', 'Market update', 'Rents rose this quarter.')`,
    [E2E_REALTY],
  );
  const [nl] = await sql<{ id: string }>(
    `insert into public.newsletters (workspace_id, subject, body)
     values (${WS}, 'E2E template pick', '') returning id`,
    [E2E_REALTY],
  );

  await signIn(page);
  await goto(page, `${BASE}/outreach/sequences/new`);
  await hydrated(page);
  const editor = page.getByTestId("sequence-editor");
  await editor.getByTestId("seq-add-step").click();
  await editor.getByTestId("seq-add-step").click();
  const first = editor.getByTestId("seq-step").nth(0);
  const second = editor.getByTestId("seq-step").nth(1);

  // An email step lists email templates only, and fills the subject and message.
  const emailPicker = first.getByTestId("seq-template-0");
  await expect(emailPicker.locator("option", { hasText: "E2E text nudge" })).toHaveCount(0);
  await emailPicker.selectOption({ label: "E2E email intro" });
  await expect(first.getByLabel("Subject", { exact: true })).toHaveValue("About {company}");
  await expect(first.getByLabel("Message", { exact: true })).toHaveValue(
    "Hi {first_name}, would you sell?",
  );

  // A text step lists text templates only.
  const smsPicker = second.getByTestId("seq-template-1");
  await expect(smsPicker.locator("option", { hasText: "E2E email intro" })).toHaveCount(0);
  await smsPicker.selectOption({ label: "E2E text nudge" });
  await expect(second.getByLabel("Message", { exact: true })).toHaveValue(
    "Hi {first_name}, following up.",
  );

  // Newsletters are the same for everyone: templates with merge fields aren't offered.
  await goto(page, `${BASE}/outreach/newsletters/${nl.id}`);
  await hydrated(page);
  const nlPicker = page.getByTestId("nl-template");
  await expect(nlPicker.locator("option", { hasText: "E2E email intro" })).toHaveCount(0);
  await nlPicker.selectOption({ label: "E2E market update" });
  await expect(page.getByLabel(/Subject line/)).toHaveValue("Market update");
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("Rents rose this quarter.");
});
