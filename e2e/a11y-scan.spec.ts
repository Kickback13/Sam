import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";

/**
 * WCAG 2.1 A/AA scan (axe-core) of the main Housing4All screens. CLAUDE.md rule 8.
 * Fails on any violation; the message lists each rule and the first offending elements.
 */
const WS = `(select id from public.workspaces where slug = $1)`;

async function scan(page: import("@playwright/test").Page) {
  const r = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .analyze();
  return r.violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help} — ${v.nodes
        .slice(0, 3)
        .map((n) => n.target.join(" "))
        .join(" | ")}`,
  );
}

test("main Housing4All screens have no WCAG A/AA violations", async ({ page }) => {
  await sql(
    `delete from public.properties where workspace_id = ${WS} and address = '7 Axe Scan Way'`,
    [E2E_REALTY],
  );
  const [{ id }] = await sql<{ id: string }>(
    `insert into public.properties (workspace_id, address, city, zip, units)
     values (${WS}, '7 Axe Scan Way', 'San Diego', '92104', 6) returning id`,
    [E2E_REALTY],
  );
  await signIn(page);
  const base = `/w/${E2E_REALTY}`;
  const problems: string[] = [];
  for (const path of [
    `${base}`,
    `${base}/deal-finder`,
    `${base}/properties`,
    `${base}/properties/${id}`,
    `${base}/properties/${id}/analysis`,
    `${base}/analyze`,
    `${base}/people`,
    `${base}/pipeline`,
  ]) {
    await goto(page, path);
    for (const p of await scan(page)) problems.push(`${path.replace(base, "") || "/"}: ${p}`);
  }
  expect(problems, problems.join("\n")).toEqual([]);
});
