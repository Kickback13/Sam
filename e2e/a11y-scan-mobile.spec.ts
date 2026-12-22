import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { E2E_REALTY } from "./h4a-helpers";
import { goto, signIn } from "./helpers";

/** WCAG 2.1 A/AA scan at phone width (390px project), where labels and menus change (ADR-079). */
test("main Housing4All screens have no WCAG A/AA violations at 390px", async ({ page }) => {
  await signIn(page);
  const base = `/w/${E2E_REALTY}`;
  const problems: string[] = [];
  for (const path of [
    base,
    `${base}/deal-finder`,
    `${base}/properties`,
    `${base}/analyze`,
    `${base}/people`,
    `${base}/pipeline`,
    `${base}/messages`,
    `${base}/tasks`,
  ]) {
    await goto(page, path);
    const r = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    for (const v of r.violations)
      problems.push(
        `${path.replace(base, "") || "/"}: ${v.id} (${v.impact}): ${v.help} — ${v.nodes
          .slice(0, 3)
          .map((n) => n.html.slice(0, 160))
          .join(" | ")}`,
      );
  }
  expect(problems, problems.join("\n")).toEqual([]);
});
