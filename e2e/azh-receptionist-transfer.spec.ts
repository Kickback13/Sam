import { createHmac } from "node:crypto";

import { expect, test } from "@playwright/test";

import { E2E_AZH_SLUG } from "./azh-helpers";
import { sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";
import { startTwilioSmsMock, type TwilioSmsMock } from "./twilio-sms-mock";

const WS = `(select id from public.workspaces where slug = $1)`;
const SECRET = "e2e-receptionist-tool-secret-0123456789"; // matches playwright.config.ts (test-only)
const TWILIO_TOKEN = "e2e-twilio-auth-token"; // matches playwright.config.ts (test-only)
const CALLER = "+17605550627";
const CALL_SID = `CA${"e2e7".repeat(8)}`;

let mock: TwilioSmsMock;

async function clean() {
  await sql(
    `delete from public.receptionist_calls where workspace_id = ${WS} and from_number = $2`,
    [E2E_AZH_SLUG, CALLER],
  );
  await sql(
    `delete from public.tasks where workspace_id = ${WS} and title like 'Call back %0627%'`,
    [E2E_AZH_SLUG],
  );
  await sql(`delete from public.contacts where workspace_id = ${WS} and $2 = any (phone_keys)`, [
    E2E_AZH_SLUG,
    CALLER,
  ]);
  for (const t of ["receptionist_settings", "receptionist_tokens"])
    await sql(`delete from public.${t} where workspace_id = ${WS}`, [E2E_AZH_SLUG]);
}

test.beforeAll(async () => {
  mock = await startTwilioSmsMock();
  await clean();
});
test.afterAll(async () => {
  await clean();
  await new Promise((r) => mock.server.close(r));
});

test("AI receptionist transfers a caller to a person (ADR-058)", async ({
  page,
  request,
  baseURL,
}) => {
  await signIn(page);
  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist?tab=setup`);
  await page.getByTestId("receptionist-create-token").click();
  const voiceUrl =
    (await page.getByTestId("receptionist-urls").locator("code").first().textContent()) ?? "";
  const token = voiceUrl.match(/twilio\/([0-9a-f]+)\/voice/)?.[1] ?? "";
  expect(token).not.toBe("");
  const twilio = (path: string, params: Record<string, string>) => {
    const data =
      `${baseURL}${path}` +
      Object.keys(params)
        .sort()
        .map((k) => k + params[k])
        .join("");
    const sig = createHmac("sha1", TWILIO_TOKEN).update(data).digest("base64");
    return request.post(path, { form: params, headers: { "X-Twilio-Signature": sig } });
  };
  const transfer = async () =>
    (
      await request.post(`/api/receptionist/tools/${token}/transfer`, {
        data: { caller: "(760) 555-0627", call_id: "CA-e2e-ai-leg", language: "en" },
        headers: { "X-Receptionist-Tool-Secret": SECRET },
      })
    ).json();

  // A live call from Michael's test caller, as Twilio reports it.
  const voice = await twilio(`/api/receptionist/twilio/${token}/voice`, {
    CallSid: CALL_SID,
    From: CALLER,
    To: "+19153360730",
  });
  expect(voice.status()).toBe(200);

  // Off by default: the AI is told to take a message, and Twilio isn't touched.
  const off = await transfer();
  expect(off).toMatchObject({ ok: false });
  expect(off.message).toMatch(/Take a message/);
  expect(mock.callUpdates).toHaveLength(0);

  // Turning it on needs a number.
  const box = page.getByTestId("receptionist-ai-transfer");
  await expect(box).not.toBeChecked();
  await box.check();
  await page.getByTestId("receptionist-save").click();
  await expect(page.getByText("Add the number to transfer callers to")).toBeVisible();
  await page.getByTestId("receptionist-transfer-to").fill("(619) 555-0100");
  await page.getByTestId("receptionist-save").click();
  await expectToast(page, "Receptionist settings saved");

  const on = await transfer();
  expect(on).toMatchObject({ ok: true });
  expect(on.message).toMatch(/^Transferring the caller/);
  expect(mock.callUpdates).toHaveLength(1);
  expect(mock.callUpdates[0].callSid).toBe(CALL_SID);
  expect(mock.callUpdates[0].twiml).toContain("<Number>+16195550100</Number>");
  expect(mock.callUpdates[0].twiml).toContain(
    `/api/receptionist/twilio/${token}/after-transfer?lang=en`,
  );

  // Asking again while it rings doesn't ring twice.
  expect((await transfer()).ok).toBe(true);
  expect(mock.callUpdates).toHaveLength(1);

  // The person picks up.
  const after = await twilio(`/api/receptionist/twilio/${token}/after-transfer?lang=en`, {
    CallSid: CALL_SID,
    From: CALLER,
    To: "+19153360730",
    DialCallStatus: "completed",
  });
  expect(after.status()).toBe(200);
  expect(await after.text()).toContain("<Hangup/>");

  const [row] = await sql<{ transfer_status: string; transfer_to: string }>(
    `select transfer_status, transfer_to from public.receptionist_calls where workspace_id = ${WS} and provider_call_id = $2`,
    [E2E_AZH_SLUG, CALL_SID],
  );
  expect(row).toEqual({ transfer_status: "answered", transfer_to: "+16195550100" });

  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist`);
  await expect(page.getByTestId("call-transfer").first()).toHaveText(
    "Transferred to (619) 555-0100: picked up",
  );
});
