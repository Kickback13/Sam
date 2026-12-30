import { expect, test } from "@playwright/test";

import { E2E_AZH_SLUG } from "./azh-helpers";
import { E2E_REALTY, sql } from "./h4a-helpers";
import { ADMIN_EMAIL, goto, signIn } from "./helpers";

const PREFIX = "e2e-minutes-";
const clean = () =>
  sql(`delete from public.receptionist_calls where provider_call_id like $1`, [`${PREFIX}%`]);

// The e2e workspaces are demo workspaces, which only ever count themselves. For the shared
// count, this file treats them as real businesses while it runs, then puts them back.
const setDemo = (on: boolean) =>
  sql(`update public.workspaces set is_demo = $1 where slug = any($2)`, [
    on,
    [E2E_REALTY, E2E_AZH_SLUG],
  ]);

test.describe.configure({ mode: "serial" });
test.beforeAll(async () => {
  await clean();
  await setDemo(false);
});
test.afterAll(async () => {
  await setDemo(true);
  await clean();
});

async function seed(slug: string, id: string, secs: number) {
  await sql(
    `insert into public.receptionist_calls (workspace_id, provider, provider_call_id, outcome, duration_secs, started_at)
     values ((select id from public.workspaces where slug = $1), 'elevenlabs', $2, 'answered_by_ai', $3, now())`,
    [slug, PREFIX + id, secs],
  );
}

/** The meter's total: this month's AI minutes in every non-demo business the admin belongs to. */
async function expectedMinutes() {
  const [r] = await sql<{ secs: string }>(
    `select coalesce(sum(c.duration_secs), 0)::text as secs
       from public.receptionist_calls c
       join public.workspaces w on w.id = c.workspace_id and not w.is_demo
       join public.workspace_members m on m.workspace_id = w.id
       join auth.users u on u.id = m.user_id and u.email = $1
      where c.outcome = 'answered_by_ai'
        and c.started_at >= (date_trunc('month', now() at time zone 'America/Los_Angeles')
                               at time zone 'America/Los_Angeles')`,
    [ADMIN_EMAIL],
  );
  return Math.ceil(Number(r.secs) / 60);
}

test("Receptionist: AI minutes meter counts both businesses on the shared voice plan", async ({
  page,
}) => {
  // 700 s here + 300 s at AZH = over the free plan's 15 minutes, whatever else ran this month.
  await seed(E2E_REALTY, "realty", 700);
  await seed(E2E_AZH_SLUG, "azh", 300);
  const [azh] = await sql<{ name: string }>(`select name from public.workspaces where slug = $1`, [
    E2E_AZH_SLUG,
  ]);

  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/receptionist`);
  const meter = page.getByTestId("ai-minutes");
  await expect(meter).toBeVisible();
  await expect(meter).toHaveAttribute("data-level", "over");
  await expect(page.getByTestId("ai-minutes-used")).toContainText(
    `About ${await expectedMinutes()} of 15 minutes used`,
  );
  await expect(page.getByTestId("ai-minutes-used")).toContainText(azh.name);
  await expect(page.getByTestId("ai-minutes-warning")).toContainText("used up");
  await expect(meter.getByRole("progressbar", { name: "AI minutes used" })).toHaveAttribute(
    "aria-valuemax",
    "15",
  );

  // The same total shows in the other business.
  await goto(page, `/w/${E2E_AZH_SLUG}/receptionist`);
  await expect(page.getByTestId("ai-minutes")).toHaveAttribute("data-level", "over");
});

test("Receptionist: a demo workspace's meter counts only itself", async ({ page }) => {
  await setDemo(true);
  const [r] = await sql<{ secs: string }>(
    `select coalesce(sum(duration_secs), 0)::text as secs from public.receptionist_calls
      where workspace_id = (select id from public.workspaces where slug = $1)
        and outcome = 'answered_by_ai'
        and started_at >= (date_trunc('month', now() at time zone 'America/Los_Angeles')
                             at time zone 'America/Los_Angeles')`,
    [E2E_REALTY],
  );
  await signIn(page);
  await goto(page, `/w/${E2E_REALTY}/receptionist`);
  const used = page.getByTestId("ai-minutes-used");
  await expect(used).toContainText(`About ${Math.ceil(Number(r.secs) / 60)} of 15 minutes used`);
  await expect(used).not.toContainText("this business:");
});
