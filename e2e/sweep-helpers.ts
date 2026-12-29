import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";

/**
 * Checks the page that is open now (CLAUDE.md rules 8 and 9): no WCAG 2.1 A/AA violations and
 * no sideways scroll. Returns one line per problem, prefixed with `label`.
 */
export async function checkScreen(page: Page, label: string): Promise<string[]> {
  const problems: string[] = [];
  // YouTube's player (training videos) is third-party markup we can't change.
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .exclude('iframe[src*="youtube"]')
    .analyze();
  for (const v of r.violations)
    problems.push(
      `${label}: ${v.id} (${v.impact}): ${v.help} — ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(" "))
        .join(" | ")}`,
    );
  const overflow = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth <= w + 1) return null;
    const wide = [...document.querySelectorAll("body *")]
      .filter((el) => {
        const b = el.getBoundingClientRect();
        if (b.right <= w + 1 || b.width === 0) return false;
        for (let p = el.parentElement; p; p = p.parentElement) {
          const o = getComputedStyle(p).overflowX;
          if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return false;
        }
        return true;
      })
      .slice(0, 3)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`);
    return `${document.documentElement.scrollWidth}px wide: ${wide.join(" | ")}`;
  });
  if (overflow) problems.push(`${label}: scrolls sideways (${overflow})`);
  return problems;
}
