import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";
import { LOB_KEY, startLobMock } from "./lob-mock";

const BASE = `/w/${E2E_REALTY}`;
const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "e2e-letter";

async function clean() {
  await sql(`delete from public.contacts where workspace_id = ${WS} and $2 = any(tags)`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(`delete from public.outreach_settings where workspace_id = ${WS}`, [E2E_REALTY]);
}

test.beforeAll(async () => {
  await clean();
  await sql(
    `insert into public.contacts (workspace_id, first_name, last_name, tags, address, city, state, zip, dnc)
     values (${WS}, 'Lena', 'Letter', $2, '100 Example St', 'San Diego', 'CA', '92104', false),
            (${WS}, 'Ned', 'Noaddress', $2, null, null, null, null, false),
            (${WS}, 'Dora', 'Donotcontact', $2, '200 Example St', 'San Diego', 'CA', '92116', true)`,
    [E2E_REALTY, [TAG]],
  );
});
test.afterAll(clean);

test("letters: mail merge preview, skipped people, print letters and labels (ADR-060)", async ({
  page,
}) => {
  await signIn(page);
  await goto(page, `${BASE}/outreach/letters`);
  await expect(
    page
      .getByRole("navigation", { name: "Outreach" })
      .getByRole("link", { name: "Letters", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("letters-no-address")).toBeVisible();

  await page.getByTestId("letter-tags").fill(TAG);
  await expect(page.getByTestId("letters-summary")).toContainText(
    "1 letter ready · 3 matched · 2 skipped",
  );
  await page.getByText("Who is skipped and why").click();
  const skipped = page.getByTestId("letters-skipped");
  await expect(skipped.getByRole("listitem").filter({ hasText: "Ned Noaddress" })).toContainText(
    "No mailing address",
  );
  await expect(
    skipped.getByRole("listitem").filter({ hasText: "Dora Donotcontact" }),
  ).toContainText("Do not contact");

  // Nothing to print until the letter has words.
  await expect(page.getByTestId("letters-print")).toBeDisabled();
  await page
    .getByTestId("letter-body")
    .fill("Dear {first_name},\n\nWould you consider selling your building?");
  const preview = page.frameLocator('[data-testid="letters-preview"]').locator("body");
  await expect(preview).toContainText("Dear Lena,");
  await expect(preview).toContainText("100 Example St");
  await expect(preview).toContainText("San Diego, CA 92104");

  // The draft survives a reload (kept in this browser only).
  await page.reload();
  await expect(page.getByTestId("letter-body")).toHaveValue(/Would you consider selling/);

  // Print opens a print-ready document with one page per letter.
  await page.evaluate(() => {
    // headless print dialogs are a no-op, but keep the test from depending on it
    window.print = () => {};
  });
  const [popup] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByTestId("letters-print").click(),
  ]);
  await expect(popup.locator("section.letter")).toHaveCount(1);
  await expect(popup.locator("body")).toContainText("Dear Lena,");
  await popup.close();

  const [labels] = await Promise.all([
    page.waitForEvent("popup"),
    page.getByTestId("letters-labels").click(),
  ]);
  await expect(labels.locator(".label")).toHaveCount(1);
  await expect(labels.locator(".label")).toContainText("Lena Letter");
  await labels.close();

  await expect
    .poll(async () => {
      const rows = await sql<{ n: string }>(
        `select count(*) as n from public.audit_log where workspace_id = ${WS}
           and action in ('letters.printed', 'letters.labels_printed') and created_at > now() - interval '5 minutes'`,
        [E2E_REALTY],
      );
      return Number(rows[0].n);
    })
    .toBeGreaterThanOrEqual(2);
});

test("letters: a free Lob test-mode proof of the first letter, nothing mailed (ADR-071)", async ({
  page,
}) => {
  const mock = await startLobMock();
  try {
    await sql(
      `insert into public.outreach_settings (workspace_id, sender_name, mailing_address)
       values (${WS}, 'E2E Sender', '3683 University Ave, San Diego, CA 92104')
       on conflict (workspace_id) do update set sender_name = excluded.sender_name,
         mailing_address = excluded.mailing_address`,
      [E2E_REALTY],
    );
    await signIn(page);
    await goto(page, `${BASE}/outreach/letters`);
    await expect(page.getByTestId("mail-vendor")).toContainText("Lob, test mode");
    await page.getByTestId("letter-tags").fill(TAG);
    await page.getByTestId("letter-body").fill("Dear {first_name},\n\nA proof letter.");
    await page.getByTestId("mail-proof").click();
    await expect(page.getByTestId("mail-proof-result")).toContainText(
      "Proof ready for Lena Letter",
    );
    await expect(page.getByRole("link", { name: "Open the PDF" })).toHaveAttribute(
      "href",
      /ltr_e2e0001\.pdf$/,
    );
    expect(mock.requests).toHaveLength(1);
    const body = mock.requests[0].body as {
      to: { name: string; address_zip: string };
      from: { address_line1: string };
      file: string;
      address_placement: string;
    };
    expect(body.to).toMatchObject({ name: "Lena Letter", address_zip: "92104" });
    expect(body.from.address_line1).toBe("3683 University Ave");
    expect(body.file).toContain("Dear Lena,");
    expect(body.address_placement).toBe("insert_blank_page");
    expect(mock.requests[0].auth).toContain(Buffer.from(`${LOB_KEY}:`).toString("base64"));
    const rows = await sql<{ n: string }>(
      `select count(*) as n from public.audit_log where workspace_id = ${WS}
         and action = 'letters.mail_proof' and created_at > now() - interval '5 minutes'`,
      [E2E_REALTY],
    );
    expect(Number(rows[0].n)).toBeGreaterThanOrEqual(1);
  } finally {
    await new Promise((r) => mock.server.close(r));
  }
});
