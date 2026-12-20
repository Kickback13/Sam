-- =============================================================================
-- H4A RLS suite: the AI receptionist books calls (ADR-057).
--
-- Same pattern as the other suites (rolled-back fixtures, impersonation).
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_receptionist_ai_booking_rls.sql
--
-- Covers: off by default; an agent and another business can't switch it on; the
-- token sees only its own business's open times, and only when both the AI switch
-- and the booking page are on; a booking lands as a contact + booking + task with
-- an "AI receptionist" note; a taken time is refused; a construction business has
-- no booking page; unknown tokens are refused.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_receptionist_ai_booking_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_receptionist_ai_booking_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $rec$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000007f0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000007f1';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000007f2';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000007f1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000007f2';
  token_a text;
  token_b text;
  n bigint;
  j jsonb;
  first_slot timestamptz;
  ok_flag boolean;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'h4a-aibook-rls-admin@rls.test'), (agent_a, 'h4a-aibook-rls-agent@rls.test'),
                 (admin_b, 'h4a-aibook-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'AI Booking RLS A', 'h4a-aibook-rls-test-a', 'real_estate', true),
           (ws_b, 'AI Booking RLS B', 'h4a-aibook-rls-test-b', 'construction', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_b, admin_b, 'admin');
    -- Booking page: every day 08:00–20:00, no notice, so there are always open times.
    insert into public.booking_settings (workspace_id, enabled, min_notice_hours, hours, host_user_id)
    values (ws_a, false, 0,
            '{"sun":[["08:00","20:00"]],"mon":[["08:00","20:00"]],"tue":[["08:00","20:00"]],"wed":[["08:00","20:00"]],"thu":[["08:00","20:00"]],"fri":[["08:00","20:00"]],"sat":[["08:00","20:00"]]}',
            admin_a),
           (ws_b, true, 0, '{"mon":[["08:00","20:00"]]}', admin_b);

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    insert into public.receptionist_settings (workspace_id, enabled) values (ws_a, true);
    select count(*) into n from public.receptionist_settings where workspace_id = ws_a and not ai_booking;
    results := results || jsonb_build_object('test', 'the AI can''t book until someone turns it on', 'passed', n = 1, 'detail', n);
    token_a := public.receptionist_create_token(ws_a);

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ai_booking = true where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t turn it on', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ai_booking = true where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'another business can''t turn it on', 'passed', n = 0, 'detail', n);
    insert into public.receptionist_settings (workspace_id, enabled, ai_booking) values (ws_b, true, true);
    token_b := public.receptionist_create_token(ws_b);

    -- ---------- the agent's tools (anon + token) ----------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    j := public.receptionist_ai_slots(token_a, null);
    results := results || jsonb_build_object('test', 'switched off: no times offered', 'passed', j ->> 'status' = 'off', 'detail', j ->> 'status');
    begin
      perform public.receptionist_ai_book(token_a, now() + interval '1 day', 'Ana Caller', '(760) 555-0623', null, null, 'en', 'CA-rls-1');
      ok_flag := false;
    exception when sqlstate 'PT404' then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'switched off: booking refused', 'passed', ok_flag, 'detail', null);

    perform set_config('role', 'postgres', true);
    update public.receptionist_settings set ai_booking = true where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    j := public.receptionist_ai_slots(token_a, null);
    results := results || jsonb_build_object('test', 'booking page off: no times offered', 'passed', j ->> 'status' = 'closed', 'detail', j ->> 'status');

    perform set_config('role', 'postgres', true);
    update public.booking_settings set enabled = true where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    j := public.receptionist_ai_slots(token_a, null);
    results := results || jsonb_build_object('test', 'both on: up to 8 open times from the booking page', 'passed',
      j ->> 'status' = 'ok' and jsonb_array_length(j -> 'slots') between 1 and 8, 'detail', j ->> 'status');
    first_slot := (j -> 'slots' ->> 0)::timestamptz;

    j := public.receptionist_ai_slots(token_a, ((now() at time zone 'America/Los_Angeles')::date + 3));
    results := results || jsonb_build_object('test', 'times can start from a later day', 'passed',
      ((j -> 'slots' ->> 0)::timestamptz at time zone 'America/Los_Angeles')::date
        >= (now() at time zone 'America/Los_Angeles')::date + 3, 'detail', j -> 'slots' ->> 0);

    j := public.receptionist_ai_book(token_a, first_slot, 'Ana Caller', '(760) 555-0623', null, 'Duplex in North Park', 'es', 'CA-rls-1');
    results := results || jsonb_build_object('test', 'the AI books a time', 'passed',
      j ->> 'booking_id' is not null and (j ->> 'starts_at')::timestamptz = first_slot
        and (j ->> 'meeting_minutes')::int = 30, 'detail', j ->> 'booking_id');

    begin
      perform public.receptionist_ai_book(token_a, first_slot, 'Ben Other', '(760) 555-0624', null, null, 'en', 'CA-rls-2');
      ok_flag := false;
    exception when sqlstate 'PT409' then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'a taken time is refused', 'passed', ok_flag, 'detail', null);

    begin
      perform public.receptionist_ai_book(token_a, first_slot + interval '1 hour', 'X', '(760) 555-0625', null, null, 'en', 'CA-rls-3');
      ok_flag := false;
    exception when sqlstate '22023' then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'the booking page''s own checks apply (name too short)', 'passed', ok_flag, 'detail', null);

    j := public.receptionist_ai_slots(token_b, null);
    results := results || jsonb_build_object('test', 'a construction business has no booking page', 'passed', j ->> 'status' = 'closed', 'detail', j ->> 'status');

    begin
      perform public.receptionist_ai_slots(repeat('0', 48), null);
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'an unknown token is refused', 'passed', ok_flag, 'detail', null);

    perform set_config('role', 'postgres', true);
    select count(*) into n from public.bookings b join public.contacts c on c.id = b.contact_id
     where b.workspace_id = ws_a and b.starts_at = first_slot and b.note like 'Booked by the AI receptionist%'
       and c.phone_keys @> array['+17605550623'] and c.language = 'es';
    results := results || jsonb_build_object('test', 'it lands as a booking on a (Spanish) contact with an AI note', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.tasks where workspace_id = ws_a and title like 'Booked call: Ana Caller%' and assigned_to = admin_a;
    results := results || jsonb_build_object('test', 'the host gets the usual booked-call task', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.audit_log where workspace_id = ws_a and action = 'receptionist.ai_booked';
    results := results || jsonb_build_object('test', 'it''s in the audit log', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.bookings where workspace_id = ws_b;
    results := results || jsonb_build_object('test', 'nothing landed in the other business', 'passed', n = 0, 'detail', n);

    raise exception using errcode = 'RLSOK', message = 'rolling back AI booking RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'h4a-aibook-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-aibook-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_receptionist_ai_booking_rls_suite();
