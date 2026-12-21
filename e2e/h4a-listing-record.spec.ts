import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";
import { RENTCAST_KEY, startRentCastMock, type RentCastMock } from "./rentcast-mock";

const WS = `(select id from public.workspaces where slug = $1)`;

let mock: RentCastMock;
let listingId = "";

async function disconnect() {
  await sql(
    `delete from public.integrations where workspace_id = ${WS} and provider = 'data_api'`,
    [E2E_REALTY],
  );
  await sql(`delete from vault.secrets where name = 'data_api_key:' || ${WS}::text`, [E2E_REALTY]);
}

test.beforeAll(async () => {
  mock = await startRentCastMock();
  await sql(`delete from public.property_data_pulls where workspace_id = ${WS}`, [E2E_REALTY]);
  await disconnect();
  await sql(
    `delete from public.h4a_listings where workspace_id = ${WS} and address = '100 Rentcast Way'`,
    [E2E_REALTY],
  );
  // The record says 24 units; the listing says 20, so the check must flag it.
  [{ id: listingId }] = await sql<{ id: string }>(
    `insert into public.h4a_listings (workspace_id, origin, source_label, address, city, zip, street_key, apn, units, year_built)
     values (${WS}, 'manual', 'E2E', '100 Rentcast Way', 'San Diego', '92104', '100 rentcast way', '453-000-11-00', 20, 1985)
     returning id`,
    [E2E_REALTY],
  );
});

test.afterAll(async () => {
  await new Promise((r) => mock.server.close(r));
  await disconnect();
});

test("Deal Finder: check a listing against its property record, mismatch flagged, request counted (ADR-072)", async ({
  page,
}) => {
  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/deal-finder/${listingId}`);
  const panel = page.getByTestId("county-status");
  await expect(panel).toContainText("Not connected");
  await expect(panel.getByTestId("listing-record-check")).toHaveCount(0);

  await goto(page, `/w/${E2E_REALTY}/settings/integrations/property-data`);
  await page.getByLabel("RentCast API key").fill(RENTCAST_KEY);
  await page.getByLabel("Monthly request limit").fill("5");
  await page.getByTestId("data-api-save").click();
  await expectToast(page, "RentCast connected");

  await goto(page, `/w/${E2E_REALTY}/deal-finder/${listingId}`);
  await expect(panel).toContainText("0 of 5 requests used");
  await panel.getByTestId("listing-record-check").click();
  const result = panel.getByTestId("listing-record-result");
  await expect(result).toContainText("Differs from the listing");
  await expect(result.locator('tr[data-result="different"]')).toContainText("Units");
  await expect(result.locator('tr[data-result="same"]')).toHaveCount(2); // APN by digits, year built
  await expect(result).toContainText("Example Family Trust");
  await expect(result).toContainText("RentCast property record");
  await expect(panel).toContainText("1 of 5 requests used");
  expect(mock.requests.filter((r) => r.path === "/v1/properties")).toHaveLength(1);

  // Nothing on the listing changed: a person still decides.
  const [row] = await sql<{ verification_status: string; units: number }>(
    `select verification_status, units from public.h4a_listings where id = $1`,
    [listingId],
  );
  expect(row).toEqual({ verification_status: "unverified", units: 20 });
});
