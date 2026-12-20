-- =============================================================================
-- AZH Track RLS suite: receptionist morning summary (ADR-056).
--
-- Same pattern as the other suites (rolled-back fixtures, impersonation).
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/azh_receptionist_digest_rls.sql
--
-- Covers: admins set it, agents and other businesses can't; nobody reads or
-- writes the key hash; only an admin makes a key; the job key returns only its
-- own business's calls for that day, once; off/unknown key/bad day refused; a
-- failed run can be retried; anon can't read the table.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/azh_receptionist_digest_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.azh_receptionist_digest_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $rec$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000007e0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000007e1';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000007e2';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000007e1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000007e2';
  y date := (now() at time zone 'America/Los_Angeles')::date - 1;
  key_a text;
  key_b text;
  n bigint;
  j jsonb;
  ok_flag boolean;
  err text;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'azh-recdigest-rls-admin@rls.test'), (agent_a, 'azh-recdigest-rls-agent@rls.test'),
                 (admin_b, 'azh-recdigest-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'Digest RLS A', 'azh-recdigest-rls-test-a', 'construction', true),
           (ws_b, 'Digest RLS B', 'azh-recdigest-rls-test-b', 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_b, admin_b, 'admin');
    -- Calls (written by the webhook functions in real life): two yesterday in A
    -- (one answered by a person, so not listed), one the day before, one in B.
    insert into public.receptionist_calls (workspace_id, provider, provider_call_id, outcome, caller_name, started_at)
    values (ws_a, 'twilio', 'rls-d-1', 'answered_by_ai', 'Yesterday AI', (y + time '09:00') at time zone 'America/Los_Angeles'),
           (ws_a, 'twilio', 'rls-d-2', 'answered', 'Picked up', (y + time '10:00') at time zone 'America/Los_Angeles'),
           (ws_a, 'twilio', 'rls-d-3', 'voicemail', 'Two days ago', (y - 1 + time '23:30') at time zone 'America/Los_Angeles'),
           (ws_b, 'twilio', 'rls-d-4', 'missed', 'Other business', (y + time '09:00') at time zone 'America/Los_Angeles');

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);

    insert into public.receptionist_digest_settings (workspace_id, enabled, sms_recipients)
    values (ws_a, true, array['+16195550100']);
    select count(*) into n from public.receptionist_digest_settings where workspace_id = ws_a and enabled;
    results := results || jsonb_build_object('test', 'an admin turns it on with a phone number', 'passed', n = 1, 'detail', n);

    begin
      update public.receptionist_digest_settings set sms_recipients = array['555'] where workspace_id = ws_a;
      ok_flag := false;
    exception when check_violation then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'a malformed phone number is refused', 'passed', ok_flag, 'detail', null);

    begin
      update public.receptionist_digest_settings set key_hash = repeat('a', 64) where workspace_id = ws_a;
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'nobody writes the key hash directly', 'passed', ok_flag, 'detail', null);

    begin
      perform key_hash from public.receptionist_digest_settings where workspace_id = ws_a;
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'nobody reads the key hash', 'passed', ok_flag, 'detail', null);

    key_a := public.receptionist_digest_create_key(ws_a);
    results := results || jsonb_build_object('test', 'an admin makes the schedule key', 'passed',
      key_a ~ '^[0-9a-f]{48}$', 'detail', length(key_a));

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    update public.receptionist_digest_settings set enabled = false where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t change it', 'passed', n = 0, 'detail', n);
    begin
      perform public.receptionist_digest_create_key(ws_a);
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'an agent can''t make a key', 'passed', ok_flag, 'detail', null);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.receptionist_digest_settings where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'another business can''t see it', 'passed', n = 0, 'detail', n);
    update public.receptionist_digest_settings set enabled = false where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'another business can''t change it', 'passed', n = 0, 'detail', n);
    begin
      perform public.receptionist_digest_create_key(ws_a);
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'another business can''t make its key', 'passed', ok_flag, 'detail', null);
    key_b := public.receptionist_digest_create_key(ws_b); -- B's summary stays off

    -- ---------- the scheduled job (anon, key only) ----------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    begin
      perform 1 from public.receptionist_digest_settings;
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'anon can''t read the settings', 'passed', ok_flag, 'detail', null);

    j := public.receptionist_digest_claim(key_a, y);
    results := results || jsonb_build_object('test', 'the key returns yesterday''s unanswered calls of its own business only',
      'passed', j ->> 'status' = 'ready' and jsonb_array_length(j -> 'calls') = 1
                and j -> 'calls' -> 0 ->> 'caller_name' = 'Yesterday AI'
                and j -> 'sms_recipients' = '["+16195550100"]'::jsonb,
      'detail', j ->> 'status' || ' ' || coalesce(jsonb_array_length(j -> 'calls'), -1));

    j := public.receptionist_digest_claim(key_a, y);
    results := results || jsonb_build_object('test', 'a day is handed out once', 'passed', j ->> 'status' = 'done', 'detail', j ->> 'status');

    perform public.receptionist_digest_finish(key_a, y, 'failed', 'Twilio was down', 1);
    j := public.receptionist_digest_claim(key_a, y);
    results := results || jsonb_build_object('test', 'a failed day can be retried', 'passed', j ->> 'status' = 'ready', 'detail', j ->> 'status');
    perform public.receptionist_digest_finish(key_a, y, 'sent', null, 1);
    j := public.receptionist_digest_claim(key_a, y);
    results := results || jsonb_build_object('test', 'a sent day isn''t sent again', 'passed', j ->> 'status' = 'done', 'detail', j ->> 'status');

    j := public.receptionist_digest_claim(key_b, y);
    results := results || jsonb_build_object('test', 'a business with it switched off gets nothing', 'passed', j ->> 'status' = 'off', 'detail', j ->> 'status');

    begin
      perform public.receptionist_digest_claim(repeat('0', 48), y);
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'an unknown key is refused', 'passed', ok_flag, 'detail', null);

    begin
      perform public.receptionist_digest_claim(key_a, y - 30);
      ok_flag := false;
    exception when sqlstate '22023' then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'only the last week can be asked for', 'passed', ok_flag, 'detail', null);

    begin
      perform public.receptionist_digest_finish(repeat('0', 48), y, 'sent', null, 0);
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'an unknown key can''t record a result', 'passed', ok_flag, 'detail', null);

    perform set_config('role', 'postgres', true);
    select count(*) into n from public.audit_log where workspace_id = ws_a and action like 'receptionist.digest_%';
    results := results || jsonb_build_object('test', 'key and runs are in the audit log', 'passed', n >= 3, 'detail', n);

    raise exception using errcode = 'RLSOK', message = 'rolling back receptionist digest RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'azh-recdigest-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'azh-recdigest-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.azh_receptionist_digest_rls_suite();
