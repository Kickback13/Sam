import { expect, test, type Page } from "@playwright/test";

import { E2E_AZH_SLUG } from "./azh-helpers";
import { E2E_REALTY, sql } from "./h4a-helpers";
import { ADMIN_EMAIL, goto, hydrated, password } from "./helpers";
import { checkScreen } from "./sweep-helpers";

/**
 * Screen sweep at 390px of the pages people outside the team see: sign-in, the booking page,
 * the web forms, the AZH estimate request form, unsubscribe, invites, and the Network member
 * app. Each must have no WCAG 2.1 A/AA violations and must not scroll sideways. Local stack
 * only: the switched-on pages are seeded here and switched back off at the end.
 */
const WS = `(select id from public.workspaces where slug = $1)`;
const TAG = "Sweep 390 public";
const MEMBER_EMAIL = "e2e-member@example.test";

async function sweep(page: Page, paths: string[], visited: string[], problems: string[]) {
  for (const path of paths) {
    const res = await page.goto(path);
    await page.waitForLoadState("networkidle");
    const status = res?.status() ?? 0;
    const finalPath = new URL(page.url()).pathname;
    const bare = path.split("?")[0];
    visited.push(`${status} ${path}${finalPath !== bare ? ` -> ${finalPath}` : ""}`);
    if (status >= 400) {
      problems.push(`${path}: HTTP ${status}`);
      continue;
    }
    problems.push(...(await checkScreen(page, path)));
  }
}

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  // Switch the public pages on (they are off by default).
  await sql(
    `insert into public.booking_settings (workspace_id, enabled, host_user_id)
     select ${WS}, true, u.id from auth.users u where u.email = $2
     on conflict (workspace_id) do update set enabled = true, host_user_id = excluded.host_user_id`,
    [E2E_REALTY, ADMIN_EMAIL],
  );
  for (const slug of [E2E_REALTY, E2E_AZH_SLUG])
    await sql(
      `insert into public.web_form_settings (workspace_id, enabled) values (${WS}, true)
       on conflict (workspace_id) do update set enabled = true`,
      [slug],
    );
  // Rows the token pages need.
  await sql(`delete from public.newsletters where workspace_id = ${WS} and subject = $2`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(`delete from public.contacts where workspace_id = ${WS} and last_name = $2`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(`delete from public.invites where workspace_id = ${WS} and email = $2`, [
    E2E_REALTY,
    "sweep-invite@example.test",
  ]);
  await sql(`delete from public.network_invites where workspace_id = ${WS} and name = $2`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(`delete from public.network_posts where workspace_id = ${WS} and title = $2`, [
    E2E_REALTY,
    TAG,
  ]);
  await sql(
    `insert into public.contacts (workspace_id, first_name, last_name, emails)
     values (${WS}, 'Screen', $2, '[{"value":"sweep-public@example.test","is_primary":true}]')`,
    [E2E_REALTY, TAG],
  );
  await sql(
    `insert into public.network_members (workspace_id, user_id, display_name)
     select w.id, u.id, 'Nina Member' from public.workspaces w, auth.users u
     where w.slug = $1 and u.email = $2
     on conflict (workspace_id, user_id) do update set status = 'active'`,
    [E2E_REALTY, MEMBER_EMAIL],
  );
});

test.afterAll(async () => {
  await sql(`update public.booking_settings set enabled = false where workspace_id = ${WS}`, [
    E2E_REALTY,
  ]);
  for (const slug of [E2E_REALTY, E2E_AZH_SLUG])
    await sql(`update public.web_form_settings set enabled = false where workspace_id = ${WS}`, [
      slug,
    ]);
});

test("public pages pass WCAG A/AA and fit 390px (signed out)", async ({ page }) => {
  test.setTimeout(300_000);
  const [send] = await sql<{ token: string }>(
    `with nl as (
       insert into public.newsletters (workspace_id, subject, body)
       values (${WS}, $2, 'Hi') returning id, workspace_id)
     insert into public.newsletter_sends (workspace_id, newsletter_id, contact_id, email, status)
     select nl.workspace_id, nl.id, c.id, 'sweep-public@example.test', 'queued'
     from nl, public.contacts c
     where c.workspace_id = nl.workspace_id and c.last_name = $2
     returning unsubscribe_token as token`,
    [E2E_REALTY, TAG],
  );
  const [invite] = await sql<{ token: string }>(
    `insert into public.invites (workspace_id, email, role) values (${WS}, $2, 'agent') returning token`,
    [E2E_REALTY, "sweep-invite@example.test"],
  );
  const [join] = await sql<{ token: string }>(
    `insert into public.network_invites (workspace_id, name) values (${WS}, $2) returning token`,
    [E2E_REALTY, TAG],
  );
  const start = new Date(Date.now() + 3 * 86_400_000);
  start.setUTCHours(17, 0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60_000);
  const booked = new URLSearchParams({ start: start.toISOString(), end: end.toISOString() });

  const paths = [
    "/login",
    `/b/${E2E_REALTY}`,
    `/b/${E2E_REALTY}?lang=es`,
    `/b/${E2E_REALTY}/booked?${booked}`,
    `/f/${E2E_REALTY}`,
    `/f/${E2E_REALTY}?lang=es`,
    `/f/${E2E_REALTY}/thanks`,
    `/f/${E2E_REALTY}/embed`,
    `/f/${E2E_REALTY}/embed/thanks`,
    `/f/${E2E_AZH_SLUG}`,
    `/f/${E2E_AZH_SLUG}/thanks`,
    `/r/${E2E_AZH_SLUG}`,
    `/r/${E2E_AZH_SLUG}?lang=es`,
    `/r/${E2E_AZH_SLUG}/thanks`,
    `/r/${E2E_AZH_SLUG}/embed`,
    `/r/${E2E_AZH_SLUG}/embed/thanks`,
    `/unsubscribe/${send.token}`,
    `/unsubscribe/${send.token}?lang=es`,
    `/invite/${invite.token}`,
    `/n/${E2E_REALTY}/join/${join.token}`,
  ];
  const visited: string[] = [];
  const problems: string[] = [];
  await sweep(page, paths, visited, problems);
  console.log(`visited (signed out):\n${visited.join("\n")}`);
  expect(problems, problems.join("\n")).toEqual([]);
});

test("Network member app passes WCAG A/AA and fits 390px", async ({ page }) => {
  test.setTimeout(300_000);
  const [post] = await sql<{ id: string }>(
    `insert into public.network_posts (workspace_id, title, body) values (${WS}, $2, 'Screen sweep post')
     returning id`,
    [E2E_REALTY, TAG],
  );
  const base = `/n/${E2E_REALTY}`;
  await goto(page, `/login?next=${encodeURIComponent(base)}`);
  await page.getByLabel("Work email").fill(MEMBER_EMAIL);
  await page.getByLabel(/Password/).fill(password());
  await page.getByTestId("login-submit").click();
  await page.waitForURL(new RegExp(`${base}$`));
  await hydrated(page);

  const paths = [
    base,
    `${base}/deals`,
    `${base}/events`,
    `${base}/members`,
    `${base}/me`,
    `${base}/posts/${post.id}`,
  ];
  const visited: string[] = [];
  const problems: string[] = [];
  await sweep(page, paths, visited, problems);
  console.log(`visited (Network member):\n${visited.join("\n")}`);
  expect(problems, problems.join("\n")).toEqual([]);
});
