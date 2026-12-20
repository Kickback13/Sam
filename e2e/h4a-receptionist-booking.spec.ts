import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;
const SECRET = "e2e-receptionist-tool-secret-0123456789"; // matches playwright.config.ts (test-only)
const CALLER = "+17605550626";
const ALL_DAY = `{"sun":[["08:00","20:00"]],"mon":[["08:00","20:00"]],"tue":[["08:00","20:00"]],"wed":[["08:00","20:00"]],"thu":[["08:00","20:00"]],"fri":[["08:00","20:00"]],"sat":[["08:00","20:00"]]}`;

async function clean() {
  await sql(
    `delete from public.bookings where workspace_id = ${WS} and note like 'Booked by the AI receptionist%'`,
    [E2E_REALTY],
  );
  await sql(
    `delete from public.tasks where workspace_id = ${WS} and title like 'Booked call: Robin AI%'`,
    [E2E_REALTY],
  );
  await sql(`delete from public.contacts where workspace_id = ${WS} and $2 = any (phone_keys)`, [
    E2E_REALTY,
    CALLER,
  ]);
  for (const t of ["receptionist_settings", "receptionist_tokens", "booking_settings"])
    await sql(`delete from public.${t} where workspace_id = ${WS}`, [E2E_REALTY]);
}

test.beforeAll(clean);
test.afterAll(clean);

test("AI receptionist books a call on the booking page during a call (ADR-057)", async ({
  page,
  request,
}) => {
  await sql(
    `insert into public.booking_settings (workspace_id, enabled, min_notice_hours, hours) values (${WS}, true, 0, $2::jsonb)`,
    [E2E_REALTY, ALL_DAY],
  );
  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/receptionist?tab=setup`);
  await page.getByTestId("receptionist-create-token").click();
  const voiceUrl =
    (await page.getByTestId("receptionist-urls").locator("code").first().textContent()) ?? "";
  const token = voiceUrl.match(/twilio\/([0-9a-f]+)\/voice/)?.[1] ?? "";
  expect(token).not.toBe("");
  const tool = (name: string, data: unknown, secret: string | null = SECRET) =>
    request.post(`/api/receptionist/tools/${token}/${name}`, {
      data,
      headers: secret ? { "X-Receptionist-Tool-Secret": secret } : {},
    });

  // Wrong secret: refused. Right secret but switched off: "take a message".
  expect((await tool("availability", {}, "wrong-secret")).status()).toBe(401);
  const off = await (await tool("availability", {})).json();
  expect(off).toMatchObject({ ok: false });
  expect(off.message).toMatch(/Take a message/);

  // Turn it on in Setup.
  const box = page.getByTestId("receptionist-ai-booking");
  await expect(box).not.toBeChecked();
  await box.check();
  await page.getByTestId("receptionist-save").click();
  await expectToast(page, "Receptionist settings saved");

  const avail = await (await tool("availability", {})).json();
  expect(avail.ok).toBe(true);
  expect(avail.slots.length).toBeGreaterThan(0);
  expect(avail.slots[0].label).toMatch(/ at \d{1,2}:\d{2} (AM|PM)$/);

  const booked = await (
    await tool("book", {
      start: avail.slots[0].start,
      name: "Robin AI-Caller",
      phone: "(760) 555-0626",
      note: "Wants to talk about selling a fourplex",
      call_id: "CA-e2e-booking",
    })
  ).json();
  expect(booked.ok).toBe(true);
  expect(booked.message).toMatch(/^Booked for /);

  // Same time again: taken.
  const again = await (
    await tool("book", {
      start: avail.slots[0].start,
      name: "Other Caller",
      phone: "(760) 555-0627",
    })
  ).json();
  expect(again).toMatchObject({ ok: false });
  expect(again.message).toMatch(/just taken/);

  const [row] = await sql<{ n: number }>(
    `select count(*)::int as n from public.bookings b join public.contacts c on c.id = b.contact_id
      where b.workspace_id = ${WS} and b.note like 'Booked by the AI receptionist%fourplex%' and $2 = any (c.phone_keys)`,
    [E2E_REALTY, CALLER],
  );
  expect(row.n).toBe(1);
});
