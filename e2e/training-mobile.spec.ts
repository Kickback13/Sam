import { expect, test } from "@playwright/test";

import { E2E_AZH_SLUG } from "./azh-helpers";
import { goto, signIn } from "./helpers";

test("Training works at 390px: no sideways scroll", async ({ page }) => {
  await signIn(page);
  await goto(page, `/w/${E2E_AZH_SLUG}/training`);
  await expect(page.getByRole("heading", { name: "Training", level: 1 })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
