import { expect, test } from "@playwright/test";

import { E2E_AZH_SLUG } from "./azh-helpers";
import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  for (const slug of [E2E_REALTY, E2E_AZH_SLUG]) {
    await sql(`delete from public.web_form_submissions where workspace_id = ${WS}`, [slug]);
    await sql(`delete from public.web_form_settings where workspace_id = ${WS}`, [slug]);
  }
  await sql(
    `delete from public.tasks where workspace_id in (${WS}, (select id from public.workspaces where slug = $2))
       and (title like 'Call seller lead: Web Seller%' or title like 'Review job application: Web Applicant%')`,
    [E2E_REALTY, E2E_AZH_SLUG],
  );
  await sql(
    `delete from public.activities where workspace_id = ${WS} and metadata->>'event' = 'web_form_seller'`,
    [E2E_REALTY],
  );
  await sql(
    `delete from public.contacts where workspace_id = ${WS} and phone_keys && array['+16195550188']`,
    [E2E_REALTY],
  );
});

test("Item 9: seller web form — off by default, switched on, a seller submits signed out, staff review it", async ({
  page,
  browser,
}) => {
  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  expect((await pub.goto(`/f/${E2E_REALTY}`))?.status()).toBe(404);

  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/settings/web-form`);
  await expect(page.getByRole("heading", { name: "Seller lead form" })).toBeVisible();
  await expect(page.getByTestId("web-form-share")).toHaveCount(0);
  await page.getByTestId("web-form-enabled").check();
  await page.getByLabel(/Intro text/).fill("Own a building in San Diego? Tell us about it.");
  await page.getByTestId("web-form-save").click();
  await expectToast(page, "Form saved and switched on");
  await expect(page.getByTestId("web-form-link")).toContainText(`/f/${E2E_REALTY}`);
  await expect(page.getByTestId("web-form-embed")).toContainText(`/f/${E2E_REALTY}/embed`);

  // The embed page may be framed by Sam's website; the normal page may not.
  const embed = await visitor.request.get(`/f/${E2E_REALTY}/embed`);
  expect(embed.headers()["content-security-policy"]).toContain("frame-ancestors *");
  expect(embed.headers()["x-frame-options"]).toBeUndefined();
  const full = await visitor.request.get(`/f/${E2E_REALTY}`);
  expect(full.headers()["x-frame-options"]).toBe("DENY");

  // A seller fills it in, signed out. Checks run before anything is saved.
  await pub.goto(`/f/${E2E_REALTY}`);
  await expect(pub.getByText("Own a building in San Diego? Tell us about it.")).toBeVisible();
  await pub.getByLabel("Your name").fill("Web Seller");
  await pub.getByLabel("Phone", { exact: true }).fill("123");
  await pub.getByTestId("web-form-submit").click();
  await expect(pub.getByTestId("web-form-error")).toBeVisible();
  await pub.getByLabel("Phone", { exact: true }).fill("(619) 555-0188");
  await pub.getByLabel("Property address").fill("4100 Park Blvd, San Diego");
  await pub.getByLabel(/Number of units/).fill("12");
  await pub.getByLabel("When would you like to sell?").selectOption("6_months");
  await pub.getByLabel(/Anything we should know/).fill("Two buildings on one lot.");
  await pub.getByTestId("web-form-submit").click();
  await expect(pub.getByTestId("web-form-thanks")).toBeVisible();

  // It became a contact (seller, tagged) with a callback task; no texting consent was given.
  const [row] = await sql<{ roles: string[]; tags: string[]; sms_consent: string; tasks: string }>(
    `select c.roles, c.tags, c.sms_consent::text,
            (select count(*) from public.tasks k where k.related_id = c.id and k.title like 'Call seller lead: Web Seller%')::text as tasks
       from public.contacts c where c.workspace_id = ${WS} and c.phone_keys && array['+16195550188']`,
    [E2E_REALTY],
  );
  expect(row.roles).toContain("seller");
  expect(row.tags).toContain("web-seller-form");
  expect(row.sms_consent).toBe("none");
  expect(row.tasks).toBe("1");

  // Staff see it and mark it reviewed.
  await goto(page, `/w/${E2E_REALTY}/settings/web-form`);
  const item = page.getByTestId("web-form-submission").filter({ hasText: "Web Seller" });
  await expect(item).toContainText("4100 Park Blvd, San Diego · 12 units · Within 6 months");
  await expect(item).toContainText("No texting consent");
  await item.getByTestId("web-form-mark-reviewed").click();
  await expect(item).toContainText("Reviewed");
  await expect(item.getByRole("link", { name: /Open contact/ })).toBeVisible();

  await visitor.close();
});

test("Item 9: AZH job application — a review task, no contact", async ({ page, browser }) => {
  await signIn(page);
  await goto(page, `/w/${E2E_AZH_SLUG}/settings/web-form`);
  await expect(page.getByRole("heading", { name: "Job application" })).toBeVisible();
  await page.getByTestId("web-form-enabled").check();
  await page.getByLabel(/Positions/).fill("Framer\nPainter");
  await page.getByTestId("web-form-save").click();
  await expectToast(page, "Form saved and switched on");

  const visitor = await browser.newContext();
  const pub = await visitor.newPage();
  await pub.goto(`/f/${E2E_AZH_SLUG}/embed`);
  await expect(pub.getByRole("heading", { name: "Apply to join our crew" })).toBeVisible();
  await pub.getByLabel("Your name").fill("Web Applicant");
  await pub.getByLabel("Phone", { exact: true }).fill("760-555-0177");
  await pub.getByLabel("Position").selectOption("Framer");
  await pub.getByLabel(/Years of experience/).fill("6");
  await pub.getByTestId("web-form-submit").click();
  await expect(pub.getByTestId("web-form-thanks")).toBeVisible();
  await expect(pub).toHaveURL(new RegExp(`/f/${E2E_AZH_SLUG}/embed/thanks$`));

  const [row] = await sql<{ contact: string | null; title: string }>(
    `select s.contact_id::text as contact, k.title
       from public.web_form_submissions s join public.tasks k on k.id = s.task_id
      where s.workspace_id = ${WS} and s.name = 'Web Applicant'`,
    [E2E_AZH_SLUG],
  );
  expect(row.contact).toBeNull();
  expect(row.title).toBe("Review job application: Web Applicant (Framer)");

  await goto(page, `/w/${E2E_AZH_SLUG}/settings/web-form`);
  await expect(
    page.getByTestId("web-form-submission").filter({ hasText: "Web Applicant" }),
  ).toContainText("Framer · 6 yrs experience");
  await visitor.close();
});

test("Item 9: web forms work at 390px — public pages and the staff page, no sideways scroll", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = () =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  for (const path of [`/f/${E2E_REALTY}`, `/f/${E2E_AZH_SLUG}`, `/f/${E2E_REALTY}/embed/thanks`]) {
    await page.goto(path);
    await expect(page.getByRole("heading").first()).toBeVisible();
    expect(await overflow(), `horizontal overflow on ${path}`).toBeLessThanOrEqual(1);
  }
  await signIn(page);
  for (const slug of [E2E_REALTY, E2E_AZH_SLUG]) {
    await goto(page, `/w/${slug}/settings/web-form`);
    expect(
      await overflow(),
      `horizontal overflow on ${slug} web form settings`,
    ).toBeLessThanOrEqual(1);
  }
});
