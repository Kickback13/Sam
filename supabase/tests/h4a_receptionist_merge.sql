-- =============================================================================
-- AI receptionist (ADR-048): the AI leg folds into its parent call — one row, one task.
--
-- Same pattern as the other suites (rolled-back fixtures, impersonation).
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_receptionist_merge.sql
--
-- Covers, for each order the events can arrive in:
--   A) start → after-ai (learns the AI leg SID) → AI report: one row, one task, name +
--      summary + transcript on the parent, task title/notes updated, call length kept
--   B) start → AI report (matched by caller + line + time) → after-ai: one row, one task
--   C) AI report with no caller number makes its own row → after-ai folds it in and the
--      leg row, its activity and its open task are gone
--   D) a different caller at the same moment is never merged
--   E) another workspace's report never lands on this workspace's call
--   F) the "Caller" contact made at the start of the call takes the AI's name (ADR-049)
--   G) a contact a person already named keeps its name
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_receptionist_merge.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_receptionist_merge_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $mrg$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000009a0';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000009b0';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000009a1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000009b1';
  token_a text;
  token_b text;
  line text := '+19415550121';
  t0 timestamptz := now();
  n bigint;
  r public.receptionist_calls;
  tk public.tasks;
  ai_report jsonb;
  ct public.contacts;
  known uuid;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'h4a-recm-rls-a@rls.test'), (admin_b, 'h4a-recm-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'Receptionist merge A', 'h4a-recm-rls-test-a', 'real_estate', true),
           (ws_b, 'Receptionist merge B', 'h4a-recm-rls-test-b', 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_b, admin_b, 'admin');

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    insert into public.receptionist_settings (workspace_id, enabled, ring_seconds) values (ws_a, true, 15);
    insert into public.receptionist_routes (workspace_id, name, forward_to, is_default, assignee_user_id)
    values (ws_a, 'Sam', '+16195550100', true, admin_a);
    select public.receptionist_create_token(ws_a) into token_a;
    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    insert into public.receptionist_settings (workspace_id, enabled, ring_seconds) values (ws_b, true, 15);
    select public.receptionist_create_token(ws_b) into token_b;

    -- Webhooks run as anon with the token, like production.
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);

    -- ---------- A) start → after-ai → AI report ----------
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-a', 'from_number', '+16195550142', 'to_number', line,
      'outcome', 'in_progress'));
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-a', 'from_number', '+16195550142', 'to_number', line,
      'outcome', 'answered_by_ai', 'ai_call_sid', 'CA-child-a'));
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-a', 'from_number', '+16195550142', 'to_number', line,
      'duration_secs', 60, 'ended_at', (t0 + interval '1 minute')::text));
    ai_report := jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-child-a', 'ai_leg', true,
      'from_number', '+16195550142', 'to_number', line, 'started_at', (t0 + interval '15 seconds')::text,
      'duration_secs', 38, 'outcome', 'answered_by_ai', 'caller_name', 'Michael Test', 'language', 'en',
      'summary', 'Wants a callback about a duplex.', 'summary_source', 'ElevenLabs',
      'transcript', '[{"role":"agent","text":"Hi","at_secs":0},{"role":"caller","text":"Hello","at_secs":2}]'::jsonb);
    perform public.receptionist_record_call(token_a, ai_report);
    -- ElevenLabs retries the webhook: still one row.
    perform public.receptionist_record_call(token_a, ai_report);

    perform set_config('role', 'postgres', true);
    select count(*) into n from public.receptionist_calls where workspace_id = ws_a and from_number = '+16195550142';
    results := results || jsonb_build_object('test', 'A: one call row when the AI answers', 'passed', n = 1, 'detail', n);
    select * into r from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-parent-a';
    results := results || jsonb_build_object('test', 'A: the parent row carries the name, summary and transcript', 'passed',
      r.caller_name = 'Michael Test' and r.summary like 'Wants a callback%' and jsonb_array_length(r.transcript) = 2
      and r.ai_call_sid = 'CA-child-a', 'detail', coalesce(r.caller_name, 'null'));
    results := results || jsonb_build_object('test', 'A: the AI leg''s length doesn''t replace the call''s', 'passed',
      r.duration_secs = 60, 'detail', r.duration_secs);
    select count(*) into n from public.tasks where workspace_id = ws_a and related_id = r.contact_id;
    results := results || jsonb_build_object('test', 'A: one follow-up task', 'passed', n = 1, 'detail', n);
    select * into tk from public.tasks where id = r.task_id;
    results := results || jsonb_build_object('test', 'A: the task picks up the caller''s name and the summary', 'passed',
      tk.title = 'Call back Michael Test (AI receptionist)' and tk.notes like 'Wants a callback%', 'detail', tk.title);
    select count(*) into n from public.activities where workspace_id = ws_a and subject_id = r.contact_id and type = 'call';
    results := results || jsonb_build_object('test', 'A: one call on the timeline', 'passed', n = 1, 'detail', n);

    -- ---------- B) start → AI report → after-ai ----------
    perform set_config('role', 'anon', true);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-b', 'from_number', '+16195550143', 'to_number', line,
      'outcome', 'in_progress'));
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-child-b', 'ai_leg', true,
      'from_number', '+16195550143', 'to_number', line, 'started_at', (now() + interval '20 seconds')::text,
      'outcome', 'answered_by_ai', 'caller_name', 'Pat Owner', 'summary', 'Selling a fourplex.'));
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-b', 'outcome', 'answered_by_ai', 'ai_call_sid', 'CA-child-b'));
    perform set_config('role', 'postgres', true);
    select count(*) into n from public.receptionist_calls where workspace_id = ws_a and from_number = '+16195550143';
    results := results || jsonb_build_object('test', 'B: AI report before after-ai still makes one row', 'passed', n = 1, 'detail', n);
    select * into r from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-parent-b';
    select count(*) into n from public.tasks where workspace_id = ws_a and related_id = r.contact_id;
    results := results || jsonb_build_object('test', 'B: one task, named', 'passed',
      n = 1 and r.caller_name = 'Pat Owner' and r.ai_call_sid = 'CA-child-b', 'detail', n);

    -- ---------- C) AI report with no caller number → own row → folded in by after-ai ----------
    perform set_config('role', 'anon', true);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-c', 'from_number', '+16195550144', 'to_number', line,
      'outcome', 'in_progress'));
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-child-c', 'ai_leg', true,
      'outcome', 'answered_by_ai', 'caller_name', 'Lee Buyer', 'summary', 'Looking for a triplex.',
      'transcript', '[{"role":"caller","text":"Hi","at_secs":1}]'::jsonb));
    perform set_config('role', 'postgres', true);
    select count(*) into n from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-child-c';
    results := results || jsonb_build_object('test', 'C: an unmatched AI report keeps its own row for now', 'passed', n = 1, 'detail', n);
    perform set_config('role', 'anon', true);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-c', 'outcome', 'answered_by_ai', 'ai_call_sid', 'CA-child-c'));
    perform set_config('role', 'postgres', true);
    select count(*) into n from public.receptionist_calls where workspace_id = ws_a and provider_call_id in ('CA-parent-c', 'CA-child-c');
    results := results || jsonb_build_object('test', 'C: after-ai folds the leg row into the parent', 'passed', n = 1, 'detail', n);
    select * into r from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-parent-c';
    select count(*) into n from public.tasks where workspace_id = ws_a and related_id = r.contact_id;
    results := results || jsonb_build_object('test', 'C: the parent has the leg''s details and one task', 'passed',
      n = 1 and r.caller_name = 'Lee Buyer' and jsonb_array_length(r.transcript) = 1 and r.summary like 'Looking%', 'detail', n);

    -- ---------- D) another caller at the same moment ----------
    perform set_config('role', 'anon', true);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-d', 'from_number', '+16195550145', 'to_number', line,
      'outcome', 'in_progress'));
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-child-d', 'ai_leg', true,
      'from_number', '+16195550199', 'to_number', line, 'started_at', now()::text,
      'outcome', 'answered_by_ai', 'caller_name', 'Someone Else'));
    perform set_config('role', 'postgres', true);
    select * into r from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-parent-d';
    results := results || jsonb_build_object('test', 'D: a different caller is never merged', 'passed',
      r.caller_name is null and r.ai_call_sid is null
      and exists (select 1 from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-child-d'),
      'detail', coalesce(r.caller_name, 'null'));

    -- ---------- E) another workspace's report ----------
    perform set_config('role', 'anon', true);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-e', 'from_number', '+16195550146', 'to_number', line,
      'outcome', 'in_progress'));
    perform public.receptionist_record_call(token_b, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-child-e', 'ai_leg', true,
      'from_number', '+16195550146', 'to_number', line, 'started_at', now()::text,
      'outcome', 'answered_by_ai', 'caller_name', 'Cross Tenant'));
    perform set_config('role', 'postgres', true);
    select * into r from public.receptionist_calls where workspace_id = ws_a and provider_call_id = 'CA-parent-e';
    results := results || jsonb_build_object('test', 'E: another workspace''s report never lands here', 'passed',
      r.caller_name is null and r.ai_call_sid is null, 'detail', coalesce(r.caller_name, 'null'));

    -- ---------- F) the placeholder contact from scenario A takes the AI's name ----------
    select ct2.* into ct from public.contacts ct2
      join public.receptionist_calls k on k.contact_id = ct2.id
     where k.workspace_id = ws_a and k.provider_call_id = 'CA-parent-a';
    results := results || jsonb_build_object('test', 'F: the "Caller" contact takes the caller''s name', 'passed',
      ct.first_name = 'Michael' and ct.last_name = 'Test', 'detail', coalesce(ct.first_name, '') || ' ' || coalesce(ct.last_name, ''));

    -- ---------- G) a contact a person named keeps its name ----------
    insert into public.contacts (workspace_id, first_name, last_name, phones)
    values (ws_a, 'Dana', 'Real', '[{"value": "(619) 555-0147", "type": "mobile", "is_primary": true}]')
    returning id into known;
    perform set_config('role', 'anon', true);
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-parent-g', 'from_number', '+16195550147', 'to_number', line,
      'outcome', 'in_progress'));
    perform public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'twilio', 'provider_call_id', 'CA-child-g', 'ai_leg', true,
      'from_number', '+16195550147', 'to_number', line, 'started_at', now()::text,
      'outcome', 'answered_by_ai', 'caller_name', 'Somebody Else'));
    perform set_config('role', 'postgres', true);
    select * into ct from public.contacts where id = known;
    results := results || jsonb_build_object('test', 'G: a contact a person named keeps its name', 'passed',
      ct.first_name = 'Dana' and ct.last_name = 'Real', 'detail', ct.first_name || ' ' || ct.last_name);

    raise exception using errcode = 'RLSOK', message = 'rolling back receptionist merge fixtures';
  exception
    when sqlstate 'RLSOK' then
      null;
  end;

  return query
  select x.ord, x.val ->> 'test', (x.val ->> 'passed')::boolean, x.val ->> 'detail'
  from jsonb_array_elements(results) with ordinality as x(val, ord)
  order by x.ord;
end;
$mrg$;

select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed,
  coalesce(string_agg(test_name || ': ' || coalesce(info, ''), E'\n') filter (where not ok), '') as failures,
  (select count(*) from public.workspaces where slug like 'h4a-recm-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-recm-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_receptionist_merge_suite();
