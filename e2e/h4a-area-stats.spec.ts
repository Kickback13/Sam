import { expect, test } from "@playwright/test";

import { startAcsMock } from "./acs-mock";
import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;

test("Census neighborhood figures show on deal analysis for the property's ZIP, with the source (ADR-074)", async ({
  page,
}) => {
  const mock = await startAcsMock();
  try {
    await sql(
      `delete from public.properties where workspace_id = ${WS} and address = '9 Census Area Way'`,
      [E2E_REALTY],
    );
    const [{ id }] = await sql<{ id: string }>(
      `insert into public.properties (workspace_id, address, city, zip, units)
       values (${WS}, '9 Census Area Way', 'San Diego', '92104', 6) returning id`,
      [E2E_REALTY],
    );
    await signIn(page);
    await goto(page, `/w/${E2E_REALTY}/properties/${id}/analysis`);
    const card = page.getByTestId("area-stats-card");
    const stats = card.getByTestId("area-stats");
    await expect(stats).toContainText("$1,890/mo");
    await expect(stats).toContainText("$71,500");
    await expect(stats).toContainText("75%");
    await expect(stats).toContainText("4.8%");
    await expect(stats).toContainText("45,210");
    await expect(card.getByTestId("area-source")).toContainText(
      "US Census ACS 5-year estimates 2020–2024 · ZIP 92104",
    );
    // Works at phone width.
    await page.setViewportSize({ width: 390, height: 844 });
    await goto(page, `/w/${E2E_REALTY}/properties/${id}/analysis`);
    await expect(card.getByTestId("area-stats")).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    // Answers are cached for a day (next.revalidate); don't assert on the mock's requests.
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});

test("the same Census figures show on a Deal Finder listing, at phone width too", async ({
  page,
}) => {
  const mock = await startAcsMock();
  try {
    await sql(
      `delete from public.h4a_listings where workspace_id = ${WS} and address = '9 Census Listing Way'`,
      [E2E_REALTY],
    );
    const [{ id }] = await sql<{ id: string }>(
      `insert into public.h4a_listings (workspace_id, origin, source_label, address, city, zip, street_key)
       values (${WS}, 'manual', 'E2E', '9 Census Listing Way', 'San Diego', '92104', '9 census listing way')
       returning id`,
      [E2E_REALTY],
    );
    await signIn(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await goto(page, `/w/${E2E_REALTY}/deal-finder/${id}`);
    const card = page.getByTestId("area-stats-card");
    await expect(card.getByTestId("area-stats")).toContainText("$1,890/mo");
    await expect(card.getByTestId("area-source")).toContainText("ZIP 92104");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});

test("rents far above the ZIP's Census median raise a warning on deal analysis (ADR-078)", async ({
  page,
}) => {
  const mock = await startAcsMock();
  try {
    await sql(
      `delete from public.properties where workspace_id = ${WS} and address = '11 High Rent Way'`,
      [E2E_REALTY],
    );
    const [{ id }] = await sql<{ id: string }>(
      `insert into public.properties (workspace_id, address, city, zip, units)
       values (${WS}, '11 High Rent Way', 'San Diego', '92104', 4) returning id`,
      [E2E_REALTY],
    );
    await signIn(page);
    await goto(page, `/w/${E2E_REALTY}/properties/${id}/analysis`);
    await page.getByTestId("uw-units").fill("4");
    await page.getByTestId("uw-add-unit-type").click();
    const row = page.getByTestId("uw-unit-mix").locator("> div.grid").last();
    await row.locator("input").nth(0).fill("2BR");
    await row.locator("input").nth(1).fill("4");
    await row.locator("input").nth(2).fill("2500");
    // $2,500 a unit is 32% above the $1,890 median: no warning.
    await expect(page.getByTestId("uw-flag-rent_above_area")).toHaveCount(0);
    await row.locator("input").nth(2).fill("4000");
    const flag = page.getByTestId("uw-flag-rent_above_area");
    await expect(flag).toContainText("Rents well above the neighborhood");
    await expect(flag).toContainText("$4,000");
    await expect(flag).toContainText("112%");
    await expect(flag).toContainText("ZIP 92104");
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});
