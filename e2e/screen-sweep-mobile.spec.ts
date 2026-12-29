import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

import { E2E_AZH_SLUG } from "./azh-helpers";
import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";

/**
 * Full screen sweep at 390px (CLAUDE.md rules 8 and 9): every workspace screen in both
 * businesses, plus the first detail page linked from each list. Each page must have no
 * WCAG 2.1 A/AA violations and must not scroll sideways.
 */
const STATIC = [
  "",
  "/today",
  "/alerts",
  "/analyze",
  "/calendar",
  "/community",
  "/companies",
  "/companies/new",
  "/deal-finder",
  "/deal-finder/emails",
  "/deal-finder/import",
  "/deal-finder/new",
  "/deal-finder/paste",
  "/messages",
  "/network",
  "/outreach",
  "/outreach/broadcast",
  "/outreach/do-not-send",
  "/outreach/letters",
  "/outreach/reviews",
  "/outreach/sequences",
  "/outreach/templates",
  "/people",
  "/people/import",
  "/people/new",
  "/pipeline",
  "/projects",
  "/properties",
  "/properties/new",
  "/prospects",
  "/receptionist",
  "/reports",
  "/requests",
  "/schedule",
  "/settings",
  "/settings/azh",
  "/settings/buy-box",
  "/settings/integrations",
  "/settings/integrations/gohighlevel",
  "/settings/integrations/property-data",
  "/settings/integrations/sms",
  "/settings/members",
  "/settings/outreach",
  "/settings/pipelines",
  "/settings/web-form",
  "/tasks",
  "/training",
];

const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "Sweep 390";

/** One record per list, so the sweep can follow a detail link. Removed first, so reruns are safe. */
async function seed(slug: string) {
  await sql(`delete from public.contacts where workspace_id = ${WS} and last_name = $2`, [
    slug,
    TAG,
  ]);
  await sql(`delete from public.companies where workspace_id = ${WS} and name = $2`, [slug, TAG]);
  await sql(`delete from public.properties where workspace_id = ${WS} and address = $2`, [
    slug,
    `1 ${TAG} Way`,
  ]);
  await sql(`delete from public.outreach_sequences where workspace_id = ${WS} and name = $2`, [
    slug,
    TAG,
  ]);
  await sql(
    `insert into public.contacts (workspace_id, first_name, last_name) values (${WS}, 'Screen', $2)`,
    [slug, TAG],
  );
  await sql(`insert into public.companies (workspace_id, name) values (${WS}, $2)`, [slug, TAG]);
  await sql(
    `insert into public.properties (workspace_id, address, city, zip, units) values (${WS}, $2, 'San Diego', '92104', 6)`,
    [slug, `1 ${TAG} Way`],
  );
  await sql(`insert into public.outreach_sequences (workspace_id, name) values (${WS}, $2)`, [
    slug,
    TAG,
  ]);
  if (slug === E2E_REALTY) {
    await sql(`delete from public.h4a_listings where workspace_id = ${WS} and address = $2`, [
      slug,
      `2 ${TAG} Way`,
    ]);
    await sql(
      `insert into public.h4a_listings (workspace_id, origin, source_label, address, street_key, city, zip, units)
       values (${WS}, 'manual', 'Screen sweep', $2, $3, 'San Diego', '92104', 8)`,
      [slug, `2 ${TAG} Way`, `2 ${TAG.toLowerCase()} way`],
    );
  }
}

/** List page → pattern of a detail link to follow from it. */
const DETAIL: [string, RegExp][] = [
  ["/people", /\/people\/[0-9a-f-]{36}$/],
  ["/companies", /\/companies\/[0-9a-f-]{36}$/],
  ["/properties", /\/properties\/[0-9a-f-]{36}$/],
  ["/deal-finder", /\/deal-finder\/[0-9a-f-]{36}$/],
  ["/projects", /\/projects\/[0-9a-f-]{36}$/],
  ["/outreach/sequences", /\/outreach\/sequences\/[0-9a-f-]{36}$/],
];

for (const slug of [E2E_REALTY, E2E_AZH_SLUG]) {
  test(`every ${slug} screen passes WCAG A/AA and fits 390px`, async ({ page }) => {
    test.setTimeout(600_000);
    await seed(slug);
    await signIn(page);
    const base = `/w/${slug}`;
    const paths = STATIC.map((p) => base + p);
    for (const [list, re] of DETAIL) {
      await goto(page, base + list);
      const hrefs = await page
        .locator("a[href]")
        .evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).pathname));
      const hit = hrefs.find((h) => re.test(h));
      if (hit) {
        paths.push(hit);
        if (list !== "/outreach/sequences" && list !== "/projects") paths.push(`${hit}/edit`);
        if (list === "/properties") paths.push(`${hit}/analysis`);
      }
    }
    const problems: string[] = [];
    const visited: string[] = [];
    for (const path of paths) {
      const res = await page.goto(path);
      await page.waitForLoadState("networkidle");
      const status = res?.status() ?? 0;
      const finalPath = new URL(page.url()).pathname;
      visited.push(
        `${status} ${path.replace(base, "") || "/"}${finalPath !== path ? ` -> ${finalPath}` : ""}`,
      );
      if (status >= 400) continue;
      // YouTube's player (training videos) is third-party markup we can't change.
      const r = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .exclude('iframe[src*="youtube"]')
        .analyze();
      for (const v of r.violations)
        problems.push(
          `${path}: ${v.id} (${v.impact}): ${v.help} — ${v.nodes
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
      if (overflow) problems.push(`${path}: scrolls sideways (${overflow})`);
    }
    console.log(`visited ${slug}:\n${visited.join("\n")}`);
    expect(problems, problems.join("\n")).toEqual([]);
  });
}
