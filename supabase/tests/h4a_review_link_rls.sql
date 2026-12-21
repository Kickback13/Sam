-- =============================================================================
-- Housing4All + AZH (ADR-066) RLS suite: the Google review link setting.
--
-- Throwaway users/workspaces in a subtransaction that is ALWAYS rolled back.
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_review_link_rls.sql
--
-- Covers: owners and admins set the link; agents and viewers can't; other
-- workspaces and anon can't read or change it; only https links of 500
-- characters or fewer, with no spaces, are accepted; clearing it works.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_review_link_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_review_link_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $sq$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-000000000af0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-000000000af1';
  viewer_a uuid := 'aaaaaaaa-0000-4000-a000-000000000af2';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-000000000af0';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-000000000af1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-000000000af1';
  link text := 'https://g.page/r/TEST-REVIEW-LINK/review';
  n bigint;
  t text;
begin
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'h4a-rev-rls-admin@rls.test'), (agent_a, 'h4a-rev-rls-agent@rls.test'),
                 (viewer_a, 'h4a-rev-rls-viewer@rls.test'), (admin_b, 'h4a-rev-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'REV RLS A', 'h4a-rev-rls-test-a', 'real_estate', true),
           (ws_b, 'REV RLS B', 'h4a-rev-rls-test-b', 'construction', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_a, viewer_a, 'viewer'), (ws_b, admin_b, 'admin');

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    insert into public.outreach_settings (workspace_id, sender_name, google_review_url, updated_by)
    values (ws_a, 'Test Sender', link, admin_a);
    select google_review_url into t from public.outreach_settings where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'admins save the review link', 'passed', t = link, 'detail', t);

    begin
      update public.outreach_settings set google_review_url = 'http://g.page/r/x', updated_by = admin_a where workspace_id = ws_a;
      results := results || jsonb_build_object('test', 'only https links are accepted', 'passed', false, 'detail', 'updated');
    exception when others then
      results := results || jsonb_build_object('test', 'only https links are accepted', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      update public.outreach_settings set google_review_url = 'https://g.page/r/x y', updated_by = admin_a where workspace_id = ws_a;
      results := results || jsonb_build_object('test', 'links with spaces are refused', 'passed', false, 'detail', 'updated');
    exception when others then
      results := results || jsonb_build_object('test', 'links with spaces are refused', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      update public.outreach_settings set google_review_url = 'https://g.page/' || repeat('x', 490), updated_by = admin_a where workspace_id = ws_a;
      results := results || jsonb_build_object('test', 'links over 500 characters are refused', 'passed', false, 'detail', 'updated');
    exception when others then
      results := results || jsonb_build_object('test', 'links over 500 characters are refused', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    select google_review_url into t from public.outreach_settings where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'agents read the review link', 'passed', t = link, 'detail', t);
    update public.outreach_settings set google_review_url = 'https://example.com/agent', updated_by = agent_a where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'agents cannot change the review link', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', viewer_a, 'role', 'authenticated')::text, true);
    update public.outreach_settings set google_review_url = 'https://example.com/viewer', updated_by = viewer_a where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'viewers cannot change the review link', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.outreach_settings where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'B cannot see A''s review link', 'passed', n = 0, 'detail', n);
    update public.outreach_settings set google_review_url = 'https://example.com/b', updated_by = admin_b where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'B cannot change A''s review link', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    update public.outreach_settings set google_review_url = null, updated_by = admin_a where workspace_id = ws_a;
    select coalesce(google_review_url, 'cleared') into t from public.outreach_settings where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'admins clear the review link', 'passed', t = 'cleared', 'detail', t);

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    begin
      select count(*) into n from public.outreach_settings;
      results := results || jsonb_build_object('test', 'anon cannot read outreach settings', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon cannot read outreach settings', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    raise exception using errcode = 'RLSOK', message = 'rolling back review link RLS fixtures';
  exception
    when sqlstate 'RLSOK' then
      null;
  end;

  return query
  select x.ord, x.val ->> 'test', (x.val ->> 'passed')::boolean, x.val ->> 'detail'
  from jsonb_array_elements(results) with ordinality as x(val, ord)
  order by x.ord;
end;
$sq$;

select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed,
  coalesce(string_agg(test_name || ': ' || coalesce(info, ''), E'\n') filter (where not ok), '') as failures,
  (select count(*) from public.workspaces where slug like 'h4a-rev-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-rev-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_review_link_rls_suite();
