-- AZH receptionist: the AI transfers a caller to a person (ADR-058).
-- Runs as one script; every fixture is rolled back. Last row: passed / failed / leftovers.

create or replace function pg_temp.azh_receptionist_transfer_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $rec$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-000000000b10';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-000000000b11';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-000000000b12';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-000000000b11';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-000000000b12';
  line text := '+19153360730';
  token_a text;
  token_b text;
  n bigint;
  j jsonb;
  r public.receptionist_calls;
  ok_flag boolean;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'azh-transfer-rls-admin@rls.test'), (agent_a, 'azh-transfer-rls-agent@rls.test'),
                 (admin_b, 'azh-transfer-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'Transfer RLS A', 'azh-transfer-rls-test-a', 'construction', true),
           (ws_b, 'Transfer RLS B', 'azh-transfer-rls-test-b', 'construction', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_b, admin_b, 'admin');

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    insert into public.receptionist_settings (workspace_id, enabled) values (ws_a, true);
    insert into public.receptionist_routes (workspace_id, name, forward_to, is_default, assignee_user_id)
    values (ws_a, 'Estimates', '+16195550111', true, admin_a);
    select count(*) into n from public.receptionist_settings where workspace_id = ws_a and not ai_transfer and transfer_to is null;
    results := results || jsonb_build_object('test', 'transfers are off, with no number, until someone sets them', 'passed', n = 1, 'detail', n);
    token_a := public.receptionist_create_token(ws_a);

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ai_transfer = true, transfer_to = '+16195550100' where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t turn transfers on', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ai_transfer = true, transfer_to = '+16195550100' where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'another business can''t turn them on', 'passed', n = 0, 'detail', n);
    insert into public.receptionist_settings (workspace_id, enabled, ai_transfer, transfer_to) values (ws_b, true, true, '+16195550199');
    token_b := public.receptionist_create_token(ws_b);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    begin
      update public.receptionist_settings set transfer_to = '619-555-0100' where workspace_id = ws_a;
      ok_flag := false;
    exception when check_violation then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'the transfer number must be a full +1 number', 'passed', ok_flag, 'detail', null);

    -- A live call, as the Twilio webhook records it.
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-transfer-a', 'from_number', '+15593490869', 'to_number', line,
      'outcome', 'in_progress'));

    j := public.receptionist_ai_transfer_start(token_a, '+15593490869', 'CA-leg-a', null);
    results := results || jsonb_build_object('test', 'switched off: no transfer', 'passed', j ->> 'status' = 'off', 'detail', j ->> 'status');

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ai_transfer = true where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    j := public.receptionist_ai_transfer_start(token_a, '+15593490869', 'CA-leg-a', null);
    results := results || jsonb_build_object('test', 'on but no number: no transfer', 'passed', j ->> 'status' = 'no_number', 'detail', j ->> 'status');

    j := public.receptionist_ai_transfer_start(token_a, '+15593490869', 'CA-leg-a', 'Estimates');
    results := results || jsonb_build_object('test', 'a department by name uses its route number', 'passed',
      j ->> 'status' = 'ok' and j ->> 'to' = '+16195550111' and j ->> 'department' = 'Estimates'
        and j ->> 'call_sid' = 'CA-transfer-a', 'detail', j ->> 'to');

    perform set_config('role', 'postgres', true);
    update public.receptionist_settings set transfer_to = '+16195550100' where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    j := public.receptionist_ai_transfer_start(token_a, '+15593490869', 'CA-leg-a', 'nobody by this name');
    results := results || jsonb_build_object('test', 'otherwise the business transfer number', 'passed',
      j ->> 'status' = 'ok' and j ->> 'to' = '+16195550100' and j ->> 'line' = line, 'detail', j ->> 'to');

    perform set_config('role', 'postgres', true);
    select * into r from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-transfer-a';
    results := results || jsonb_build_object('test', 'the call learns its AI leg, so the AI''s report lands on it', 'passed',
      r.ai_call_sid = 'CA-leg-a', 'detail', r.ai_call_sid);

    update public.receptionist_settings set transfer_to = '+15593490869' where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    j := public.receptionist_ai_transfer_start(token_a, '+15593490869', 'CA-leg-a', null);
    results := results || jsonb_build_object('test', 'never back to the caller', 'passed', j ->> 'status' = 'no_number', 'detail', j ->> 'status');
    perform set_config('role', 'postgres', true);
    update public.receptionist_settings set transfer_to = line where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    j := public.receptionist_ai_transfer_start(token_a, '+15593490869', 'CA-leg-a', null);
    results := results || jsonb_build_object('test', 'never back to the line itself', 'passed', j ->> 'status' = 'no_number', 'detail', j ->> 'status');
    perform set_config('role', 'postgres', true);
    update public.receptionist_settings set transfer_to = '+16195550100' where workspace_id = ws_a;
    perform set_config('role', 'anon', true);

    j := public.receptionist_ai_transfer_start(token_a, '+17605550000', null, null);
    results := results || jsonb_build_object('test', 'a caller with no live call can''t be transferred', 'passed', j ->> 'status' = 'no_call', 'detail', j ->> 'status');
    j := public.receptionist_ai_transfer_start(token_b, '+15593490869', null, null);
    results := results || jsonb_build_object('test', 'another business''s token can''t reach this call', 'passed', j ->> 'status' = 'no_call', 'detail', j ->> 'status');

    perform public.receptionist_transfer_update(token_a, 'CA-transfer-a', 'calling', '+16195550100');
    begin
      perform public.receptionist_transfer_update(token_a, 'CA-transfer-a', 'calling', '+16195550100');
      ok_flag := false;
    exception when sqlstate 'PT409' then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'a call is only transferred once', 'passed', ok_flag, 'detail', null);
    j := public.receptionist_ai_transfer_start(token_a, '+15593490869', 'CA-leg-a', null);
    results := results || jsonb_build_object('test', 'asking again while it rings does nothing new', 'passed', j ->> 'status' = 'already', 'detail', j ->> 'status');
    begin
      perform public.receptionist_transfer_update(token_b, 'CA-transfer-a', 'answered', null);
      ok_flag := false;
    exception when sqlstate 'PT404' then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'another business can''t record a result on it', 'passed', ok_flag, 'detail', null);

    -- The AI's report arrives (callback task made), then the person answers.
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-leg-a', 'ai_leg', true,
      'from_number', '+15593490869', 'to_number', line, 'outcome', 'answered_by_ai',
      'caller_name', 'Michael Test', 'summary', 'Wants to talk to estimates.'));
    perform public.receptionist_transfer_update(token_a, 'CA-transfer-a', 'answered', null);
    perform public.receptionist_transfer_update(token_a, 'CA-transfer-a', 'no_answer', null);

    perform set_config('role', 'postgres', true);
    select * into r from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-transfer-a';
    results := results || jsonb_build_object('test', 'the call shows who it went to and that they answered (a late result doesn''t undo it)', 'passed',
      r.transfer_status = 'answered' and r.transfer_to = '+16195550100' and r.transferred_at is not null
        and r.caller_name = 'Michael Test', 'detail', r.transfer_status);
    select count(*) into n from public.receptionist_calls where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'still one call row', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.tasks where id = r.task_id and status = 'done';
    results := results || jsonb_build_object('test', 'a person talked to them, so the callback task is closed', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.audit_log where workspace_id = ws_a and action in ('receptionist.transfer_calling', 'receptionist.transfer_answered');
    results := results || jsonb_build_object('test', 'it''s in the audit log', 'passed', n = 2, 'detail', n);

    -- A transfer nobody picks up keeps the callback task open.
    perform set_config('role', 'anon', true);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-transfer-b', 'from_number', '+16195550142', 'to_number', line,
      'outcome', 'in_progress'));
    perform public.receptionist_transfer_update(token_a, 'CA-transfer-b', 'calling', '+16195550100');
    perform public.receptionist_transfer_update(token_a, 'CA-transfer-b', 'no_answer', null);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-leg-b', 'ai_leg', true,
      'from_number', '+16195550142', 'to_number', line, 'outcome', 'answered_by_ai', 'caller_name', 'Ana Test'));
    perform set_config('role', 'postgres', true);
    select * into r from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-transfer-b';
    select count(*) into n from public.tasks where id = r.task_id and status = 'open';
    results := results || jsonb_build_object('test', 'no answer: the callback task stays open', 'passed',
      r.transfer_status = 'no_answer' and n = 1, 'detail', r.transfer_status);

    raise exception using errcode = 'RLSOK', message = 'rolling back transfer RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'azh-transfer-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'azh-transfer-rls-%@rls.test') as leftover_users
from pg_temp.azh_receptionist_transfer_rls_suite();
