import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";
import { startHudMock } from "./hud-mock";

const WS = `(select id from public.workspaces where slug = $1)`;

test("HUD fair market rents show on deal analysis for the property's ZIP, with the source", async ({
  page,
}) => {
  const mock = await startHudMock();
  try {
    await sql(
      `delete from public.properties where workspace_id = ${WS} and address = '7 Hud Rent Way'`,
      [E2E_REALTY],
    );
    const [{ id }] = await sql<{ id: string }>(
      `insert into public.properties (workspace_id, address, city, zip, county, units)
       values (${WS}, '7 Hud Rent Way', 'San Diego', '92104', 'San Diego', 4) returning id`,
      [E2E_REALTY],
    );
    await signIn(page);
    await goto(page, `/w/${E2E_REALTY}/properties/${id}/analysis`);
    const card = page.getByTestId("hud-rent-card");
    await expect(card.getByTestId("hud-rents")).toContainText("$2,860");
    await expect(card.getByTestId("hud-source")).toContainText("FY2026");
    await expect(card.getByTestId("hud-source")).toContainText("ZIP 92104");
    // Only the mock serves these numbers. Answers are cached for a day (next.revalidate), so a
    // re-run against the same build may not call the mock again; don't assert on its requests.
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});
