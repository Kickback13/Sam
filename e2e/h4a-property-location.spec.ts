import { expect, test } from "@playwright/test";

import { startCensusMock, type CensusMock } from "./census-mock";
import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, hydrated, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "E2E Map";
let mock: CensusMock;
const ids: Record<string, string> = {};

async function clean() {
  await sql(`delete from public.properties where workspace_id = ${WS} and name like $2 || '%'`, [
    E2E_REALTY,
    TAG,
  ]);
}

test.beforeAll(async () => {
  mock = await startCensusMock();
  await clean();
  const rows = await sql<{ id: string; name: string }>(
    `insert into public.properties (workspace_id, name, address, city, state, zip, county, lat, lng, field_sources)
     values (${WS}, $2 || ' found', '10 Census Way', 'San Diego', 'CA', null, 'San Diego', null, null, '{}'::jsonb),
            (${WS}, $2 || ' orange', '20 Orange Way', 'Anaheim', 'CA', '92805', 'Orange', null, null, '{}'::jsonb),
            (${WS}, $2 || ' nomatch', '30 Nowhere Rd', 'San Diego', 'CA', '92104', 'San Diego', null, null, '{}'::jsonb),
            (${WS}, $2 || ' rentcast', '40 Census Way', 'San Diego', 'CA', '92104', 'San Diego', 32.1, -117.1,
             '{"lat": {"source": "data_api", "label": "RentCast property record", "fetched_at": "2026-12-01T00:00:00Z"},
               "lng": {"source": "data_api", "label": "RentCast property record", "fetched_at": "2026-12-01T00:00:00Z"}}'::jsonb)
     returning id, name`,
    [E2E_REALTY, TAG],
  );
  for (const r of rows) ids[r.name.replace(`${TAG} `, "")] = r.id;
});
test.afterAll(async () => {
  await clean();
  await new Promise((r) => mock.server.close(r));
});

test("Map location: free Census lookup fills blanks, never overwrites (ADR-069)", async ({
  page,
}) => {
  await signIn(page);

  // Blank coordinates, ZIP and county are filled and stamped with the source.
  await goto(page, `/w/${E2E_REALTY}/properties/${ids.found}`);
  await hydrated(page);
  const card = page.getByTestId("property-location");
  await expect(card).toContainText("No coordinates yet");
  await card.getByTestId("property-locate").click();
  await expectToast(page, "Located");
  await expect(page.getByTestId("property-coordinates")).toHaveText("32.748901, -117.123456");
  await expect(card).toContainText("US Census Geocoder");
  await expect(card.getByRole("link", { name: "Open in Google Maps" })).toHaveAttribute(
    "href",
    "https://www.google.com/maps/search/?api=1&query=32.748901,-117.123456",
  );
  const [found] = await sql<{ zip: string; county: string }>(
    `select zip, county from public.properties where id = $1`,
    [ids.found],
  );
  expect(found).toEqual({ zip: "92104", county: "San Diego" });
  expect(mock.requests.at(-1)).toBe("10 Census Way, San Diego, CA");

  // Outside San Diego County: located, with a warning.
  await goto(page, `/w/${E2E_REALTY}/properties/${ids.orange}`);
  await hydrated(page);
  await page.getByTestId("property-locate").click();
  await expectToast(page, /Orange County, not San Diego/);

  // No match: nothing filled, and the miss is remembered for the bulk lookup.
  await goto(page, `/w/${E2E_REALTY}/properties/${ids.nomatch}`);
  await hydrated(page);
  await page.getByTestId("property-locate").click();
  await expectToast(page, /couldn't match this address/);
  await expect(page.getByTestId("property-geocode-miss")).toContainText("no match");

  // Coordinates from RentCast: no lookup button, nothing overwritten.
  await goto(page, `/w/${E2E_REALTY}/properties/${ids.rentcast}`);
  await expect(page.getByTestId("property-coordinates")).toHaveText("32.100000, -117.100000");
  await expect(page.getByTestId("property-locate")).toHaveCount(0);
});
