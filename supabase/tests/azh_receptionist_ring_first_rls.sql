-- =============================================================================
-- AZH Track RLS suite: forwarded lines go straight to the AI (ADR-055).
--
-- Same pattern as the other suites (rolled-back fixtures, impersonation).
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/azh_receptionist_ring_first_rls.sql
--
-- Covers: ring_first defaults to on (calls behave as before); an admin can turn it
-- off; an agent can't; another workspace can't; the webhook config returns it, and
-- returns "on" for a workspace with no settings row yet.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/azh_receptionist_ring_first_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.azh_receptionist_ring_first_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $rec$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000007d0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000007d1';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000007d2';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000007d1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000007d2';
  token_a text;
  token_b text;
  n bigint;
  b boolean;
  j jsonb;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'azh-recring-rls-admin@rls.test'), (agent_a, 'azh-recring-rls-agent@rls.test'),
                 (admin_b, 'azh-recring-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'Receptionist Ring RLS A', 'azh-recring-rls-test-a', 'construction', true),
           (ws_b, 'Receptionist Ring RLS B', 'azh-recring-rls-test-b', 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_b, admin_b, 'admin');
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);

    insert into public.receptionist_settings (workspace_id, enabled) values (ws_a, true);
    select s.ring_first into b from public.receptionist_settings s where s.workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'ring first is on by default (calls behave as before)', 'passed', b is true, 'detail', b);

    update public.receptionist_settings set ring_first = false where workspace_id = ws_a;
    select s.ring_first into b from public.receptionist_settings s where s.workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'an admin can send every call straight to the AI', 'passed', b is false, 'detail', b);
    token_a := public.receptionist_create_token(ws_a);

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ring_first = true where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t change it', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ring_first = true where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'another workspace can''t change it', 'passed', n = 0, 'detail', n);
    token_b := public.receptionist_create_token(ws_b);

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    j := public.receptionist_config(token_a);
    results := results || jsonb_build_object('test', 'the webhook config says: straight to the AI', 'passed',
      (j ->> 'ring_first')::boolean is false, 'detail', j ->> 'ring_first');
    j := public.receptionist_config(token_b);
    results := results || jsonb_build_object('test', 'no settings row yet: ring first stays on', 'passed',
      (j ->> 'ring_first')::boolean is true, 'detail', j ->> 'ring_first');

    raise exception using errcode = 'RLSOK', message = 'rolling back receptionist ring-first RLS fixtures';
  exception
    when sqlstate 'RLSOK' then
      null;
  end;

  return query
  select x.ord, x.val ->> 'test', (x.val ->> 'passed')::boolean, x.val ->> 'detail'
  from jsonb_array_elements(results) with ordinality as x(val, ord)
  order by x.ord;
end;
$rec$;

select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed,
  coalesce(string_agg(test_name || ': ' || info, E'\n') filter (where not ok), '') as failures,
  (select count(*) from public.workspaces where slug like 'azh-recring-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'azh-recring-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.azh_receptionist_ring_first_rls_suite();
