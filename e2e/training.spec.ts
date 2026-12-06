import { expect, test } from "@playwright/test";

import { E2E_AZH_SLUG, sql } from "./azh-helpers";
import { expectToast, goto, signIn } from "./helpers";
import { E2E_REALTY } from "./h4a-helpers";

const WS = `(select id from public.workspaces where slug = $1)`;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  for (const slug of [E2E_AZH_SLUG, E2E_REALTY])
    await sql(`delete from public.training_videos where workspace_id = ${WS}`, [slug]);
});

test("Training: an admin adds a video by pasting a YouTube link", async ({ page }) => {
  await signIn(page);
  await goto(page, `/w/${E2E_AZH_SLUG}/training`);
  await expect(page.getByRole("heading", { name: "Training", level: 1 })).toBeVisible();
  await expect(page.getByText("No training videos yet")).toBeVisible();

  await page.getByTestId("training-add").click();
  const form = page.getByTestId("training-new-form");
  // A link that isn't YouTube is refused with a clear message.
  await form.getByLabel("YouTube link").fill("https://vimeo.com/12345");
  await form
    .getByRole("textbox", { name: /^Title/ })
    .fill("Requests: a homeowner request comes in");
  await page.getByTestId("training-save").click();
  await expect(form.getByText(/isn't a YouTube video link/)).toBeVisible();

  await form.getByLabel("YouTube link").fill("https://youtu.be/dQw4w9WgXcQ?si=share");
  await form.getByRole("combobox", { name: /^Section/ }).selectOption("Requests & projects");
  await form.getByLabel("Length").fill("1:45");
  await form
    .getByLabel("Written steps")
    .fill("Open Requests\nPick the newest request\nBook a visit");
  await page.getByTestId("training-save").click();
  await expectToast(page, "Video added");

  const card = page.getByTestId("training-video");
  await expect(card).toHaveCount(1);
  await expect(page.getByRole("heading", { name: "Requests & projects", level: 2 })).toBeVisible();
  await expect(card.getByText("1:45")).toBeVisible();
  await expect(card.locator("iframe")).toHaveAttribute(
    "src",
    /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/,
  );
  await card.getByText("Written steps").click();
  await expect(card.getByRole("listitem").filter({ hasText: "Book a visit" })).toBeVisible();
  await expect(card.getByTestId("training-who-watched")).toContainText("Watched by 0 of");

  // Admins-only video.
  await page.getByTestId("training-add").click();
  await form.getByLabel("YouTube link").fill("https://www.youtube.com/watch?v=abcdefghijk");
  await form.getByRole("textbox", { name: /^Title/ }).fill("Settings: invite your team");
  await form.getByRole("combobox", { name: /^Section/ }).selectOption("Settings");
  await form.getByLabel("Who it's for").selectOption("admins");
  await page.getByTestId("training-save").click();
  await expectToast(page, "Video added");
  await expect(page.getByTestId("training-video")).toHaveCount(2);
});

test("Training: an agent sees everyone videos only and marks one watched", async ({ page }) => {
  await signIn(page, "e2e-outsider@example.test");
  await goto(page, `/w/${E2E_AZH_SLUG}/training`);
  const card = page.getByTestId("training-video");
  await expect(card).toHaveCount(1);
  await expect(page.getByText("Settings: invite your team")).toHaveCount(0);
  await expect(page.getByTestId("training-add")).toHaveCount(0);
  await expect(card.getByTestId("training-who-watched")).toHaveCount(0);
  await expect(page.getByTestId("training-my-progress")).toContainText("0 of 1");

  await card.getByTestId("training-watched").click();
  await expect(card.getByTestId("training-watched")).toHaveText(/Watched/);
  await expect(page.getByTestId("training-my-progress")).toContainText("1 of 1");
});

test("Training: the admin sees who watched, and edits a video", async ({ page }) => {
  await signIn(page);
  await goto(page, `/w/${E2E_AZH_SLUG}/training`);
  const card = page
    .getByTestId("training-video")
    .filter({ hasText: "Requests: a homeowner request comes in" });
  await expect(card.getByTestId("training-who-watched")).toContainText("Oscar Outsider");
  await expect(page.getByTestId("training-team")).toContainText("Oscar Outsider");

  await card.getByRole("button", { name: /^Edit/ }).click();
  const form = page.getByTestId("training-edit-form");
  await form
    .getByRole("textbox", { name: /^Title/ })
    .fill("Requests: what to do with a new request");
  await form.getByTestId("training-save").click();
  await expectToast(page, "Video updated");
  await expect(page.getByText("Requests: what to do with a new request")).toBeVisible();
});

test("Training is in both companies' menus", async ({ page }) => {
  await signIn(page);
  for (const slug of [E2E_REALTY, E2E_AZH_SLUG]) {
    await goto(page, `/w/${slug}/today`);
    await page.getByRole("navigation").first().getByRole("link", { name: "Training" }).click();
    await expect(page).toHaveURL(new RegExp(`/w/${slug}/training$`));
  }
});
