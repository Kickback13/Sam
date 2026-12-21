import { expect, test, type Page } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "e2e-review-mobile";

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

async function clean() {
  await sql(`delete from public.contacts where workspace_id = ${WS} and $2 = any(tags)`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(
    `update public.outreach_settings set google_review_url = null where workspace_id = ${WS}`,
    [E2E_REALTY],
  );
}

test.afterAll(clean);

test("Review request card works at 390px on a contact page — no sideways scroll", async ({
  page,
}) => {
  await clean();
  await sql(
    `insert into public.outreach_settings (workspace_id, google_review_url)
     values (${WS}, 'https://g.page/r/E2E-REVIEW-MOBILE-WITH-A-LONG-LINK/review')
     on conflict (workspace_id) do update set google_review_url = excluded.google_review_url`,
    [E2E_REALTY],
  );
  const [c] = await sql<{ id: string }>(
    `insert into public.contacts (workspace_id, first_name, last_name, tags, emails)
     values (${WS}, 'Mo', 'Mobile', $2,
             '[{"value": "mo.with.a.long.address@example.test", "label": "personal", "is_primary": true}]'::jsonb)
     returning id`,
    [E2E_REALTY, [TAG]],
  );
  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/people/${c.id}`);
  await expect(page.getByTestId("contact-review")).toBeVisible();
  await expect(page.getByTestId("review-open")).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(1);
<<<<<<< HEAD
  await goto(page, `/w/${E2E_REALTY}/outreach/reviews`);
  await expect(page.getByRole("heading", { name: /To ask/ })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(1);
=======
>>>>>>> origin/main
});
