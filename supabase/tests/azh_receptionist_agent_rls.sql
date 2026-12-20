-- =============================================================================
-- AZH Track RLS suite: one AI receptionist agent per business (ADR-052).
--
-- Same pattern as the other suites (rolled-back fixtures, impersonation).
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/azh_receptionist_agent_rls.sql
--
-- Covers: an admin of a construction workspace can set up the receptionist with its
-- own AI agent address; only SIP addresses are accepted; agents can't change it; the
-- webhook config returns each workspace's own address (and null where none is set),
-- only for that workspace's token; another workspace can't read or change it.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/azh_receptionist_agent_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.azh_receptionist_agent_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $rec$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000007c0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000007c1';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000007c2';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000007c1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000007c2';
  token_a text;
  token_b text;
  n bigint;
  t text;
  j jsonb;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'azh-recagent-rls-admin@rls.test'), (agent_a, 'azh-recagent-rls-agent@rls.test'),
                 (admin_b, 'azh-recagent-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'Receptionist Agent RLS A', 'azh-recagent-rls-test-a', 'construction', true),
           (ws_b, 'Receptionist Agent RLS B', 'azh-recagent-rls-test-b', 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_b, admin_b, 'admin');

    -- ---------- admin of the construction workspace ----------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    insert into public.receptionist_settings (workspace_id, enabled, ai_sip_uri)
    values (ws_a, true, 'sip:azh-agent@sip.example.test');
    select s.ai_sip_uri into t from public.receptionist_settings s where s.workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'a construction admin saves its own AI agent address', 'passed',
      t = 'sip:azh-agent@sip.example.test', 'detail', t);
    begin
      update public.receptionist_settings set ai_sip_uri = 'https://evil.example.test' where workspace_id = ws_a;
      results := results || jsonb_build_object('test', 'only a SIP address is accepted', 'passed', false, 'detail', 'saved');
    exception when others then
      results := results || jsonb_build_object('test', 'only a SIP address is accepted', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      update public.receptionist_settings set ai_sip_uri = 'sip:a b@x' where workspace_id = ws_a;
      results := results || jsonb_build_object('test', 'a SIP address with spaces is refused', 'passed', false, 'detail', 'saved');
    exception when others then
      results := results || jsonb_build_object('test', 'a SIP address with spaces is refused', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    token_a := public.receptionist_create_token(ws_a);
    results := results || jsonb_build_object('test', 'a construction admin creates its webhook token', 'passed',
      token_a is not null and char_length(token_a) >= 32, 'detail', char_length(token_a));

    -- ---------- agent of A: read only ----------
    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ai_sip_uri = 'sip:other@sip.example.test' where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t change the AI agent address', 'passed', n = 0, 'detail', n);

    -- ---------- admin of B: isolation; B has no address of its own ----------
    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.receptionist_settings where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'another workspace can''t read it', 'passed', n = 0, 'detail', n);
    update public.receptionist_settings set ai_sip_uri = null where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'another workspace can''t change it', 'passed', n = 0, 'detail', n);
    insert into public.receptionist_settings (workspace_id, enabled) values (ws_b, true);
    token_b := public.receptionist_create_token(ws_b);

    -- ---------- webhooks (anon, token in the URL) ----------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    j := public.receptionist_config(token_a);
    results := results || jsonb_build_object('test', 'the webhook config returns the workspace''s own agent', 'passed',
      j ->> 'ai_sip_uri' = 'sip:azh-agent@sip.example.test' and j ->> 'workspace_name' = 'Receptionist Agent RLS A',
      'detail', j ->> 'ai_sip_uri');
    j := public.receptionist_config(token_b);
    results := results || jsonb_build_object('test', 'a workspace without one gets null (uses the shared agent)', 'passed',
      j ? 'ai_sip_uri' and j ->> 'ai_sip_uri' is null and j ->> 'workspace_name' = 'Receptionist Agent RLS B',
      'detail', coalesce(j ->> 'ai_sip_uri', 'null'));
    begin
      perform public.receptionist_config('not-a-real-token-0000000000000000');
      results := results || jsonb_build_object('test', 'an unknown token gets nothing', 'passed', false, 'detail', 'returned');
    exception when others then
      results := results || jsonb_build_object('test', 'an unknown token gets nothing', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    begin
      select count(*) into n from public.receptionist_settings;
      results := results || jsonb_build_object('test', 'anon reads no settings', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon reads no settings', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    raise exception using errcode = 'RLSOK', message = 'rolling back receptionist agent RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'azh-recagent-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'azh-recagent-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.azh_receptionist_agent_rls_suite();
