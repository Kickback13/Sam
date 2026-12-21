-- =============================================================================
-- Housing4All Track (work item 9, ADR-065) RLS suite: web forms that replace the
-- GoHighLevel forms (seller lead form, AZH job application).
--
-- Throwaway users/workspaces in a subtransaction that is ALWAYS rolled back.
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_web_forms_rls.sql
--
-- Covers: forms are off until an admin switches them on; the public sees only
-- display data and submits only through web_form_submit(); validation; rate
-- limits; seller leads become (or merge into) a contact plus a task; job
-- applications become a task only; texting consent needs its wording; members
-- read, writers mark reviewed, viewers and other workspaces can't; nothing can
-- be removed through the API.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_web_forms_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_web_forms_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $sq$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000009f0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000009f1';
  viewer_a uuid := 'aaaaaaaa-0000-4000-a000-0000000009f2';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000009f0';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000009f1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000009f1';
  consent_words text := 'I agree to receive text messages from TEST about my property. Reply STOP to opt out.';
  sub uuid;
  sub2 uuid;
  existing uuid;
  n bigint;
  t text;
  i int;
begin
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'h4a-wf-rls-admin@rls.test'), (agent_a, 'h4a-wf-rls-agent@rls.test'),
                 (viewer_a, 'h4a-wf-rls-viewer@rls.test'), (admin_b, 'h4a-wf-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'WF RLS A', 'h4a-wf-rls-test-a', 'real_estate', true),
           (ws_b, 'WF RLS B', 'h4a-wf-rls-test-b', 'construction', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_a, viewer_a, 'viewer'), (ws_b, admin_b, 'admin');
    insert into public.contacts (workspace_id, first_name, phones, tags)
    values (ws_a, 'Existing', '[{"value": "+1 619 555 0150", "label": "mobile", "is_primary": true}]'::jsonb, array['vip'])
    returning id into existing;

    -- Off by default: the public sees nothing and can't submit.
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    select count(*) into n from public.web_form_public('h4a-wf-rls-test-a');
    results := results || jsonb_build_object('test', 'forms are off until switched on', 'passed', n = 0, 'detail', n);
    begin
      perform public.web_form_submit('h4a-wf-rls-test-a', 'Pat Seller', '619-555-0101', null, null,
        '123 Main St', 4, 'asap', null, null, false, null, null, null);
      results := results || jsonb_build_object('test', 'a closed form refuses submissions', 'passed', false, 'detail', 'submitted');
    exception when others then
      results := results || jsonb_build_object('test', 'a closed form refuses submissions', 'passed', sqlstate = 'PT404', 'detail', sqlstate);
    end;

    -- Only owners/admins switch it on.
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    begin
      insert into public.web_form_settings (workspace_id, enabled) values (ws_a, true);
      results := results || jsonb_build_object('test', 'agents cannot switch the form on', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'agents cannot switch the form on', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    insert into public.web_form_settings (workspace_id, enabled, intro) values (ws_a, true, 'Thinking of selling?');
    select count(*) into n from public.web_form_settings where workspace_id = ws_a and enabled;
    results := results || jsonb_build_object('test', 'admins switch the form on', 'passed', n = 1, 'detail', n);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    insert into public.web_form_settings (workspace_id, enabled, positions) values (ws_b, true, array['Framer', 'Painter']);
    update public.web_form_settings set enabled = false where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'B cannot change A''s form', 'passed', n = 0, 'detail', n);

    -- Public display data.
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    select form || '/' || coalesce(intro, '') into t from public.web_form_public('h4a-wf-rls-test-a');
    results := results || jsonb_build_object('test', 'Housing4All shows the seller form', 'passed', t = 'seller/Thinking of selling?', 'detail', t);
    select form || '/' || array_to_string(positions, ',') into t from public.web_form_public('h4a-wf-rls-test-b');
    results := results || jsonb_build_object('test', 'AZH shows the job application', 'passed', t = 'job_application/Framer,Painter', 'detail', t);
    begin
      select count(*) into n from public.web_form_settings;
      results := results || jsonb_build_object('test', 'anon cannot read form settings', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon cannot read form settings', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    begin
      insert into public.web_form_submissions (workspace_id, form, name, phone, property_address)
      values (ws_a, 'seller', 'Direct', '6195550109', '1 Elm St');
      results := results || jsonb_build_object('test', 'anon cannot write submissions directly', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'anon cannot write submissions directly', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    -- Seller lead: new contact + callback task, consent recorded with its wording.
    sub := public.web_form_submit('h4a-wf-rls-test-a', 'Pat Seller', '619-555-0101', 'pat@example.com', 'Corner lot',
      '123 Main St, San Diego', 4, 'asap', null, null, true, consent_words, 'https://example.com/sell', repeat('a', 64));
    results := results || jsonb_build_object('test', 'the public submits the seller form', 'passed', sub is not null, 'detail', sub);
    perform set_config('role', 'postgres', true);
    select array_to_string(c.roles, ',') || '/' || array_to_string(c.tags, ',') || '/' || c.sms_consent::text
           || '/' || coalesce(c.sms_consent_source, '')
      into t
    from public.web_form_submissions s join public.contacts c on c.id = s.contact_id where s.id = sub;
    results := results || jsonb_build_object('test', 'a seller lead becomes a contact with consent recorded',
      'passed', t = 'seller/web-seller-form/express/Seller web form (/f/h4a-wf-rls-test-a)', 'detail', t);
    select count(*) into n
    from public.web_form_submissions s join public.tasks k on k.id = s.task_id
    where s.id = sub and k.related_type = 'contact' and k.related_id = s.contact_id and k.title like 'Call seller lead: Pat Seller%';
    results := results || jsonb_build_object('test', 'a seller lead gets a callback task', 'passed', n = 1, 'detail', n);

    -- Same phone as an existing contact: merged, not duplicated; consent not invented.
    perform set_config('role', 'anon', true);
    sub2 := public.web_form_submit('h4a-wf-rls-test-a', 'Existing Person', '(619) 555-0150', null, null,
      '9 Oak Ave', null, null, null, null, false, null, null, repeat('b', 64));
    perform set_config('role', 'postgres', true);
    select coalesce(s.contact_id = existing, false)::text || '/' || array_to_string(c.tags, ',') || '/' || c.sms_consent::text
      into t
    from public.web_form_submissions s join public.contacts c on c.id = s.contact_id where s.id = sub2;
    results := results || jsonb_build_object('test', 'a known phone merges into the existing contact',
      'passed', t = 'true/vip,web-seller-form/none', 'detail', t);

    -- Validation.
    perform set_config('role', 'anon', true);
    begin
      perform public.web_form_submit('h4a-wf-rls-test-a', 'Bad Phone', '12345', null, null,
        '1 Elm St', null, null, null, null, false, null, null, null);
      results := results || jsonb_build_object('test', 'a bad phone number is refused', 'passed', false, 'detail', 'submitted');
    exception when others then
      results := results || jsonb_build_object('test', 'a bad phone number is refused', 'passed', sqlstate = '22023', 'detail', sqlstate);
    end;
    begin
      perform public.web_form_submit('h4a-wf-rls-test-a', 'No Address', '619-555-0102', null, null,
        '  ', null, null, null, null, false, null, null, null);
      results := results || jsonb_build_object('test', 'the seller form needs the property address', 'passed', false, 'detail', 'submitted');
    exception when others then
      results := results || jsonb_build_object('test', 'the seller form needs the property address', 'passed', sqlstate = '22023', 'detail', sqlstate);
    end;
    begin
      perform public.web_form_submit('h4a-wf-rls-test-a', 'No Wording', '619-555-0103', null, null,
        '1 Elm St', null, null, null, null, true, null, null, null);
      results := results || jsonb_build_object('test', 'texting consent needs its wording', 'passed', false, 'detail', 'submitted');
    exception when others then
      results := results || jsonb_build_object('test', 'texting consent needs its wording', 'passed', sqlstate = '22023', 'detail', sqlstate);
    end;

    -- Job application: task only, no CRM contact, no texting consent.
    begin
      perform public.web_form_submit('h4a-wf-rls-test-b', 'Sam Applicant', '760-555-0104', null, null,
        null, null, null, 'Astronaut', 3, false, null, null, null);
      results := results || jsonb_build_object('test', 'job applications pick from the position list', 'passed', false, 'detail', 'submitted');
    exception when others then
      results := results || jsonb_build_object('test', 'job applications pick from the position list', 'passed', sqlstate = '22023', 'detail', sqlstate);
    end;
    sub := public.web_form_submit('h4a-wf-rls-test-b', 'Sam Applicant', '760-555-0104', null, '5 years framing',
      '1 Ignored St', 9, 'asap', 'Framer', 5, true, consent_words, null, repeat('c', 64));
    perform set_config('role', 'postgres', true);
    select s.form || '/' || coalesce(s.contact_id::text, 'none') || '/' || s.sms_consent::text || '/'
           || coalesce(s.property_address, 'none') || '/' || k.title
      into t
    from public.web_form_submissions s join public.tasks k on k.id = s.task_id where s.id = sub;
    results := results || jsonb_build_object('test', 'a job application becomes a review task only',
      'passed', t = 'job_application/none/false/none/Review job application: Sam Applicant (Framer)', 'detail', t);

    -- Rate limits.
    perform set_config('role', 'anon', true);
    for i in 1..3 loop
      perform public.web_form_submit('h4a-wf-rls-test-a', 'Repeat Phone', '619-555-0105', null, null,
        '2 Elm St', null, null, null, null, false, null, null, md5('phone' || i));
    end loop;
    begin
      perform public.web_form_submit('h4a-wf-rls-test-a', 'Repeat Phone', '619-555-0105', null, null,
        '2 Elm St', null, null, null, null, false, null, null, md5('phone4'));
      results := results || jsonb_build_object('test', 'one phone number is limited to 3 an hour', 'passed', false, 'detail', 'submitted');
    exception when others then
      results := results || jsonb_build_object('test', 'one phone number is limited to 3 an hour', 'passed', sqlstate = 'PT429', 'detail', sqlstate);
    end;
    for i in 1..5 loop
      perform public.web_form_submit('h4a-wf-rls-test-a', 'Busy Browser', '619-555-0' || (200 + i)::text, null, null,
        '3 Elm St', null, null, null, null, false, null, null, repeat('d', 64));
    end loop;
    begin
      perform public.web_form_submit('h4a-wf-rls-test-a', 'Busy Browser', '619-555-0299', null, null,
        '3 Elm St', null, null, null, null, false, null, null, repeat('d', 64));
      results := results || jsonb_build_object('test', 'one visitor is limited to 5 an hour', 'passed', false, 'detail', 'submitted');
    exception when others then
      results := results || jsonb_build_object('test', 'one visitor is limited to 5 an hour', 'passed', sqlstate = 'PT429', 'detail', sqlstate);
    end;
    begin
      select count(*) into n from public.web_form_submissions;
      results := results || jsonb_build_object('test', 'anon cannot read submissions', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon cannot read submissions', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    -- Staff side.
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', viewer_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.web_form_submissions where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'members read their submissions', 'passed', n = 10, 'detail', n);
    update public.web_form_submissions set status = 'reviewed' where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'viewers cannot mark submissions', 'passed', n = 0, 'detail', n);
    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    update public.web_form_submissions set status = 'reviewed' where id = sub2;
    select coalesce(reviewed_by::text, 'null') || '/' || (reviewed_at is not null)::text into t
    from public.web_form_submissions where id = sub2;
    results := results || jsonb_build_object('test', 'writers mark reviewed (stamped with who and when)',
      'passed', t = agent_a::text || '/true', 'detail', t);
    begin
      update public.web_form_submissions set name = 'Changed' where id = sub2;
      results := results || jsonb_build_object('test', 'what the person wrote cannot be edited', 'passed', false, 'detail', 'updated');
    exception when others then
      results := results || jsonb_build_object('test', 'what the person wrote cannot be edited', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.web_form_submissions where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'B cannot see A''s submissions', 'passed', n = 0, 'detail', n);

    perform set_config('role', 'postgres', true);
    select coalesce(string_agg(table_name || ':' || privilege_type, ',' order by table_name, privilege_type), '') into t
    from information_schema.role_table_grants
    where table_schema = 'public' and table_name in ('web_form_settings', 'web_form_submissions')
      and grantee in ('authenticated', 'anon') and privilege_type not in ('SELECT', 'INSERT', 'UPDATE');
    results := results || jsonb_build_object('test', 'nothing can be removed through the API', 'passed', t = '', 'detail', t);

    raise exception using errcode = 'RLSOK', message = 'rolling back web forms RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'h4a-wf-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-wf-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_web_forms_rls_suite();
