-- =============================================================================
-- H4A RLS suite: instant team text for a hot call (ADR-082).
--
-- Same pattern as the other suites (rolled-back fixtures, impersonation).
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_receptionist_hot_alerts_rls.sql
--
-- Covers: off by default; an agent and another business can't switch it on; off, or no
-- team numbers, means no text; a claim returns only the team's own numbers, once per
-- call; unknown reasons, another business's call and unknown tokens are refused; at most
-- 10 an hour; finishing records sent/failed once, with the audit log; members see the
-- status, other businesses and anon don't.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_receptionist_hot_alerts_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_receptionist_hot_alerts_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $rec$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000009a0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000009a1';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000009b1';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000009a1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000009b1';
  token_a text;
  token_b text;
  call1 uuid;
  call2 uuid;
  call_b uuid;
  j jsonb;
  n bigint;
  t text;
  i int;
  ok_flag boolean;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'h4a-hotalert-rls-admin@rls.test'), (agent_a, 'h4a-hotalert-rls-agent@rls.test'),
                 (admin_b, 'h4a-hotalert-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'Hot Alerts RLS A', 'h4a-hotalert-rls-test-a', 'real_estate', true),
           (ws_b, 'Hot Alerts RLS B', 'h4a-hotalert-rls-test-b', 'construction', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_b, admin_b, 'admin');

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    insert into public.receptionist_settings (workspace_id, enabled) values (ws_a, true);
    select count(*) into n from public.receptionist_settings where workspace_id = ws_a and not hot_alerts;
    results := results || jsonb_build_object('test', 'no hot-call texts until someone turns it on', 'passed', n = 1, 'detail', n);
    token_a := public.receptionist_create_token(ws_a);

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set hot_alerts = true where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t turn it on', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set hot_alerts = true where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'another business can''t turn it on', 'passed', n = 0, 'detail', n);
    insert into public.receptionist_settings (workspace_id, enabled, hot_alerts) values (ws_b, true, true);
    insert into public.receptionist_digest_settings (workspace_id, sms_recipients) values (ws_b, array['+17605550909']);
    token_b := public.receptionist_create_token(ws_b);

    -- ---------- the webhook (anon + token) ----------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    call1 := public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'elevenlabs', 'provider_call_id', 'conv-hot-1', 'from_number', '+16195550401',
      'outcome', 'answered_by_ai', 'caller_name', 'Uma Urgent',
      'summary', 'Tenant reports water flooding the unit right now.'));
    j := public.receptionist_hot_alert_claim(token_a, call1, 'urgent');
    results := results || jsonb_build_object('test', 'switched off: no text', 'passed', j ->> 'status' = 'off', 'detail', j ->> 'status');

    perform set_config('role', 'postgres', true);
    update public.receptionist_settings set hot_alerts = true where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    j := public.receptionist_hot_alert_claim(token_a, call1, 'urgent');
    results := results || jsonb_build_object('test', 'on, but no team numbers: no text', 'passed', j ->> 'status' = 'no_recipients', 'detail', j ->> 'status');

    perform set_config('role', 'postgres', true);
    insert into public.receptionist_digest_settings (workspace_id, sms_recipients)
    values (ws_a, array['+16195550111', '+16195550112']);
    perform set_config('role', 'anon', true);
    j := public.receptionist_hot_alert_claim(token_a, call1, 'urgent');
    results := results || jsonb_build_object('test', 'ready: the team''s own numbers, the caller and the summary', 'passed',
      j ->> 'status' = 'ready' and j -> 'recipients' = '["+16195550111", "+16195550112"]'::jsonb
        and j ->> 'caller_name' = 'Uma Urgent' and j ->> 'from_number' = '+16195550401'
        and j ->> 'summary' like 'Tenant reports water%' and j ->> 'workspace_slug' = 'h4a-hotalert-rls-test-a',
      'detail', j ->> 'status');
    results := results || jsonb_build_object('test', 'the caller''s number is never a recipient', 'passed',
      not (j -> 'recipients') ? '+16195550401', 'detail', j -> 'recipients');
    j := public.receptionist_hot_alert_claim(token_a, call1, 'urgent');
    results := results || jsonb_build_object('test', 'one alert per call', 'passed', j ->> 'status' = 'done', 'detail', j ->> 'status');

    begin
      perform public.receptionist_hot_alert_claim(token_a, call1, 'whatever');
      ok_flag := false;
    exception when sqlstate '22023' then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'an unknown reason is refused', 'passed', ok_flag, 'detail', null);

    call_b := public.receptionist_record_call(token_b, jsonb_build_object(
      'provider', 'elevenlabs', 'provider_call_id', 'conv-hot-b', 'from_number', '+17605550402',
      'outcome', 'answered_by_ai'));
    j := public.receptionist_hot_alert_claim(token_a, call_b, 'urgent');
    results := results || jsonb_build_object('test', 'one business''s token can''t claim another''s call', 'passed', j ->> 'status' = 'off', 'detail', j ->> 'status');

    begin
      perform public.receptionist_hot_alert_claim(repeat('0', 48), call1, 'urgent');
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'an unknown token is refused', 'passed', ok_flag, 'detail', null);

    perform public.receptionist_hot_alert_finish(token_a, call1, 2, null);
    perform public.receptionist_hot_alert_finish(token_a, call1, 0, 'late duplicate');
    perform public.receptionist_hot_alert_finish(token_b, call1, 0, 'wrong business');

    call2 := public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'elevenlabs', 'provider_call_id', 'conv-hot-2', 'from_number', '+16195550403',
      'outcome', 'answered_by_ai', 'summary', 'Owner wants to sell a fourplex.'));
    j := public.receptionist_hot_alert_claim(token_a, call2, 'seller');
    perform public.receptionist_hot_alert_finish(token_a, call2, 0, 'Twilio said no');

    -- ---------- at most 10 an hour ----------
    for i in 3..10 loop
      perform public.receptionist_hot_alert_claim(token_a, public.receptionist_record_call(token_a, jsonb_build_object(
        'provider', 'elevenlabs', 'provider_call_id', 'conv-hot-' || i, 'from_number', '+1619555' || lpad((400 + i)::text, 4, '0'),
        'outcome', 'answered_by_ai')), 'urgent');
    end loop;
    j := public.receptionist_hot_alert_claim(token_a, public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'elevenlabs', 'provider_call_id', 'conv-hot-11', 'from_number', '+16195550499',
      'outcome', 'answered_by_ai')), 'urgent');
    results := results || jsonb_build_object('test', 'the 11th in an hour waits', 'passed', j ->> 'status' = 'limited', 'detail', j ->> 'status');

    begin
      select count(*) into n from public.receptionist_calls;
      ok_flag := n = 0;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'anon can''t read calls', 'passed', ok_flag, 'detail', null);

    -- ---------- what landed ----------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    select hot_alert_status into t from public.receptionist_calls where id = call1;
    results := results || jsonb_build_object('test', 'members see it was sent (a late duplicate and another business change nothing)', 'passed', t = 'sent', 'detail', t);
    select hot_alert_status into t from public.receptionist_calls where id = call2;
    results := results || jsonb_build_object('test', 'a failed send shows as failed', 'passed', t = 'failed', 'detail', t);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.receptionist_calls where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'another business can''t see the calls', 'passed', n = 0, 'detail', n);

    perform set_config('role', 'postgres', true);
    select count(*) into n from public.audit_log where workspace_id = ws_a and action = 'receptionist.hot_alert_sent' and entity_id = call1;
    results := results || jsonb_build_object('test', 'sent is in the audit log once', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.audit_log where workspace_id = ws_a and action = 'receptionist.hot_alert_failed' and entity_id = call2;
    results := results || jsonb_build_object('test', 'failed is in the audit log', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.audit_log where workspace_id = ws_b and action like 'receptionist.hot_alert%';
    results := results || jsonb_build_object('test', 'nothing logged in the other business', 'passed', n = 0, 'detail', n);

    raise exception using errcode = 'RLSOK', message = 'rolling back hot alert RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'h4a-hotalert-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-hotalert-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_receptionist_hot_alerts_rls_suite();
