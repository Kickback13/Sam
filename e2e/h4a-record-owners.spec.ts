import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;
const ADDRS = ["1 Bulk Owner Way", "2 Bulk Owner Way", "3 Bulk Owner Way", "4 Bulk Owner Way"];

async function property(address: string, ownerName: string, ownerType?: string) {
  const [{ id }] = await sql<{ id: string }>(
    `insert into public.properties (workspace_id, address, city, zip, units)
     values (${WS}, $2, 'San Diego', '92104', 4) returning id`,
    [E2E_REALTY, address],
  );
  await sql(
    `insert into public.property_data_pulls (workspace_id, property_id, provider, kind, status, payload)
     values (${WS}, $2, 'rentcast', 'record', 'found', $3::jsonb)`,
    [
      E2E_REALTY,
      id,
      JSON.stringify({
        owner: {
          names: [ownerName],
          ...(ownerType ? { type: ownerType } : {}),
          mailingAddress: {
            addressLine1: "PO Box 9",
            city: "Vista",
            state: "CA",
            zipCode: "92083",
          },
        },
      }),
    ],
  );
  return id;
}

test("ADR-076: add owners from saved records for many properties; same owner shared, set owners kept", async ({
  page,
}) => {
  await sql(
    `delete from public.properties where workspace_id = ${WS} and address = any($2::text[])`,
    [E2E_REALTY, ADDRS],
  );
  await sql(
    `delete from public.contacts where workspace_id = ${WS} and full_name in ('Jane Roe', 'Kept Owner')`,
    [E2E_REALTY],
  );
  await sql(
    `delete from public.companies where workspace_id = ${WS} and name = 'Roe Holdings LLC'`,
    [E2E_REALTY],
  );
  const a = await property(ADDRS[0], "JANE ROE");
  const b = await property(ADDRS[1], "Roe, Jane", "Individual");
  const c = await property(ADDRS[2], "ROE HOLDINGS LLC");
  const d = await property(ADDRS[3], "Someone Else");
  const [{ id: kept }] = await sql<{ id: string }>(
    `insert into public.contacts (workspace_id, first_name, last_name) values (${WS}, 'Kept', 'Owner') returning id`,
    [E2E_REALTY],
  );
  await sql(`update public.properties set owner_contact_id = $1 where id = $2`, [kept, d]);

  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/properties`);
  const box = page.getByTestId("link-record-owners");
  await expect(box).toBeVisible();
  await box.getByRole("button", { name: /Add owners to People/ }).click();
  await expectToast(page, /Linked \d+ owners/);

  const rows = await sql<{ address: string; contact: string | null; company: string | null }>(
    `select p.address, ct.full_name as contact, co.name as company
     from public.properties p
     left join public.contacts ct on ct.id = p.owner_contact_id
     left join public.companies co on co.id = p.owner_company_id
     where p.id = any($1::uuid[]) order by p.address`,
    [[a, b, c, d]],
  );
  expect(rows).toEqual([
    { address: ADDRS[0], contact: "Jane Roe", company: null },
    { address: ADDRS[1], contact: "Jane Roe", company: null },
    { address: ADDRS[2], contact: null, company: "Roe Holdings LLC" },
    { address: ADDRS[3], contact: "Kept Owner", company: null },
  ]);
  const [{ n }] = await sql<{ n: string }>(
    `select count(*) as n from public.contacts where workspace_id = ${WS} and full_name = 'Jane Roe' and deleted_at is null`,
    [E2E_REALTY],
  );
  expect(Number(n)).toBe(1);

  // Nothing left for these properties: the prompt disappears once every owner is linked.
  await goto(page, `/w/${E2E_REALTY}/properties`);
  await expect(page.getByTestId("link-record-owners")).toHaveCount(0);
});
