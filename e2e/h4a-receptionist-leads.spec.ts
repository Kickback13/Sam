import { createHmac } from "node:crypto";

import { expect, test, type APIRequestContext } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";

/**
 * A seller's call becomes a New Deal (ADR-081): an admin turns the switch on, the AI's
 * signed post-call report names a seller and an address, and the call links to the deal.
 * Local database only.
 */
const WS = `(select id from public.workspaces where slug = $1)`;
const EL_SECRET = "e2e-elevenlabs-secret"; // matches playwright.config.ts (test-only)
const ADDRESS = "4120 E2E Leads Blvd";
const PHONE = "+16195550388";

test.describe.configure({ mode: "serial" });

async function elevenLabs(request: APIRequestContext, path: string, payload: unknown) {
  const body = JSON.stringify(payload);
  const t = Math.floor(Date.now() / 1000).toString();
  const v0 = createHmac("sha256", EL_SECRET).update(`${t}.${body}`).digest("hex");
  return request.post(path, {
    data: body,
    headers: { "Content-Type": "application/json", "ElevenLabs-Signature": `t=${t},v0=${v0}` },
  });
}

async function clean() {
  await sql(
    `delete from public.receptionist_calls where workspace_id = ${WS} and provider_call_id like 'conv_e2e_lead%'`,
    [E2E_REALTY],
  );
  await sql(`delete from public.deals where workspace_id = ${WS} and title = $2`, [
    E2E_REALTY,
    `Seller call: ${ADDRESS}`,
  ]);
  await sql(`delete from public.properties where workspace_id = ${WS} and address = $2`, [
    E2E_REALTY,
    ADDRESS,
  ]);
  await sql(
    `delete from public.tasks where workspace_id = ${WS} and related_type = 'contact' and related_id in (select id from public.contacts where workspace_id = ${WS} and phone_keys @> array[$2])`,
    [E2E_REALTY, PHONE],
  );
  await sql(`delete from public.contacts where workspace_id = ${WS} and phone_keys @> array[$2]`, [
    E2E_REALTY,
    PHONE,
  ]);
  await sql(`update public.receptionist_settings set ai_leads = false where workspace_id = ${WS}`, [
    E2E_REALTY,
  ]);
}

test.beforeAll(clean);
test.afterAll(clean);

test("a seller's AI call becomes a New Deal linked from the call log", async ({
  page,
  request,
}) => {
  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/receptionist?tab=setup`);
  page.on("dialog", (d) => void d.accept());
  await page.getByTestId("receptionist-create-token").click();
  const urls = page.getByTestId("receptionist-urls");
  await expect(urls).toBeVisible();
  const elUrl = (await urls.locator("code").allTextContents()).find((u) =>
    u.includes("/api/receptionist/elevenlabs/"),
  );
  const token = elUrl?.match(/elevenlabs\/([0-9a-f]{48})/)?.[1] ?? "";
  expect(token).toMatch(/^[0-9a-f]{48}$/);

  const leads = page.getByTestId("receptionist-ai-leads");
  await expect(leads).not.toBeChecked();
  await leads.check();
  await page.getByTestId("receptionist-save").click();
  await expectToast(page, "Receptionist settings saved");

  const res = await elevenLabs(request, `/api/receptionist/elevenlabs/${token}`, {
    type: "post_call_transcription",
    data: {
      conversation_id: "conv_e2e_lead_1",
      transcript: [
        { role: "agent", message: "Housing4All, how can I help?", time_in_call_secs: 0 },
        {
          role: "user",
          message: "I own a six-unit building and I'm thinking of selling.",
          time_in_call_secs: 4,
        },
      ],
      metadata: {
        call_duration_secs: 95,
        main_language: "en",
        phone_call: { external_number: PHONE, agent_number: "+16195550000" },
      },
      analysis: {
        transcript_summary: "Owner of a six-unit building wants to sell this spring.",
        data_collection_results: {
          caller_name: { value: "Sally Seller" },
          caller_type: { value: "seller" },
          property_address: { value: ADDRESS },
          property_zip: { value: "92103" },
          property_units: { value: "6" },
        },
      },
    },
  });
  expect(res.status()).toBe(200);

  const [deal] = await sql<{ id: string; stage: string; units: number; label: string }>(
    `select d.id, s.name as stage, d.units, p.field_sources -> 'address' ->> 'label' as label
       from public.deals d
       join public.pipeline_stages s on s.id = d.stage_id
       join public.properties p on p.id = d.property_id
      where d.workspace_id = ${WS} and d.title = $2`,
    [E2E_REALTY, `Seller call: ${ADDRESS}`],
  );
  expect(deal).toMatchObject({
    stage: "New Deal",
    units: 6,
    label: "Told to the AI receptionist by the caller",
  });

  await goto(page, `/w/${E2E_REALTY}/receptionist`);
  const link = page.getByTestId("call-deal-link").first();
  await expect(link).toHaveAttribute("href", `/w/${E2E_REALTY}/pipeline?deal=${deal.id}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`deal=${deal.id}`));
  await expect(page.getByRole("dialog")).toContainText(`Seller call: ${ADDRESS}`);
});
