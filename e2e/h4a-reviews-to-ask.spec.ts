import { expect, test } from "@playwright/test";

import { E2E_REALTY, sql } from "./h4a-helpers";
import { expectToast, goto, signIn } from "./helpers";

const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "e2e-reviews-queue";
const TITLE = "E2E reviews queue";

async function clean() {
  await sql(`delete from public.deals where workspace_id = ${WS} and title like $2 || '%'`, [
    E2E_REALTY,
    TITLE,
  ]);
  await sql(
    `delete from public.activities where workspace_id = ${WS} and subject_type = 'contact'
       and subject_id in (select id from public.contacts where workspace_id = ${WS} and $2 = any(tags))`,
    [E2E_REALTY, TAG],
  );
  await sql(`delete from public.contacts where workspace_id = ${WS} and $2 = any(tags)`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(
    `update public.outreach_settings set google_review_url = null where workspace_id = ${WS}`,
    [E2E_REALTY],
  );
}

test.beforeAll(async () => {
  await clean();
  await sql(
    `insert into public.outreach_settings (workspace_id, google_review_url)
     values (${WS}, 'https://g.page/r/E2E-QUEUE/review')
     on conflict (workspace_id) do update set google_review_url = excluded.google_review_url`,
    [E2E_REALTY],
  );
  // Quinn closed (to ask), Dee closed but do-not-contact (left out), Owen still open (not listed).
  await sql(
    `with c as (
       insert into public.contacts (workspace_id, first_name, last_name, tags, emails, dnc)
       values (${WS}, 'Quinn', 'Queue', $2, '[{"value": "quinn@example.test", "is_primary": true}]'::jsonb, false),
              (${WS}, 'Dee', 'Donotcontact', $2, '[{"value": "dee@example.test", "is_primary": true}]'::jsonb, true),
              (${WS}, 'Owen', 'Open', $2, '[{"value": "owen@example.test", "is_primary": true}]'::jsonb, false)
       returning id, first_name
     ), s as (
       select st.pipeline_id, st.id, st.is_won from public.pipeline_stages st
       join public.pipelines p on p.id = st.pipeline_id and p.is_default
       where st.workspace_id = ${WS}
     )
     insert into public.deals (workspace_id, pipeline_id, stage_id, title, primary_contact_id, stage_entered_at)
     select ${WS}, s.pipeline_id, s.id, $3 || ' ' || c.first_name, c.id, now() - interval '3 days'
     from c join lateral (
       select * from s where s.is_won = (c.first_name <> 'Owen') order by s.id limit 1
     ) s on true`,
    [E2E_REALTY, [TAG], TITLE],
  );
});
test.afterAll(clean);

test("Reviews to ask: closed deals not yet asked, then logged and moved (ADR-067)", async ({
  page,
}) => {
  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/outreach/reviews`);
  const toAsk = page.getByTestId("reviews-to-ask");
  const quinn = toAsk.getByTestId("review-queue-row").filter({ hasText: "Quinn Queue" });
  await expect(quinn).toContainText(`${TITLE} Quinn · Closed since`);
  await expect(toAsk).not.toContainText("Owen Open");
  await expect(toAsk).not.toContainText("Dee Donotcontact");
  await expect(page.getByTestId("reviews-skipped-dnc")).toContainText("marked do-not-contact");

  // Ask opens Quinn's review card; logging it moves Quinn to "Already asked".
  await quinn.getByRole("link", { name: /Ask/ }).click();
  await expect(page).toHaveURL(/\/people\/[^/]+#review$/);
  await expect(page.getByTestId("contact-review")).toBeVisible();
  await page.getByTestId("review-log").click();
  await expectToast(page, "Logged on the timeline");

  await goto(page, `/w/${E2E_REALTY}/outreach/reviews`);
  await expect(page.getByTestId("reviews-asked")).toContainText("Quinn Queue");
  await expect(page.getByText("Quinn Queue")).toHaveCount(1);
});
