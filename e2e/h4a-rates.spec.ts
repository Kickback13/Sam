import { expect, test } from "@playwright/test";

import { startFredMock } from "./fred-mock";
import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;

test("market rates from FRED show on deal analysis with dates and the source (ADR-075)", async ({
  page,
}) => {
  const mock = await startFredMock();
  try {
    await sql(
      `delete from public.properties where workspace_id = ${WS} and address = '11 Rate Way'`,
      [E2E_REALTY],
    );
    const [{ id }] = await sql<{ id: string }>(
      `insert into public.properties (workspace_id, address, city, zip, units)
       values (${WS}, '11 Rate Way', 'San Diego', '92104', 8) returning id`,
      [E2E_REALTY],
    );
    await signIn(page);
    await goto(page, `/w/${E2E_REALTY}/properties/${id}/analysis`);
    const card = page.getByTestId("rates-card");
    const rates = card.getByTestId("rates");
    // The newest day without a value (".") is skipped.
    await expect(rates).toContainText("4.12%");
    await expect(rates).toContainText("6.05%");
    await expect(rates).toContainText("3.88%");
    await expect(card.getByTestId("rates-source")).toContainText("FRED");
    await expect(card).toContainText("not a loan quote");
    // Answers are cached for hours (next.revalidate); don't assert on the mock's requests.
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});
