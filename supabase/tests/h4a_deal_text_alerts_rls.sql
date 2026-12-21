-- Housing4All: deal alert texts, opt-in per person (H3, ADR-059).
-- Runs as one script; every fixture is rolled back. Last row: passed / failed / leftovers.

create or replace function pg_temp.h4a_deal_text_alerts_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $rec$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-000000000c10';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-000000000c11';
  viewer_a uuid := 'aaaaaaaa-0000-4000-a000-000000000c12';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-000000000c13';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-000000000c11';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-000000000c12';
  token_a text := 'texta' || repeat('1', 27);
  token_b text := 'textb' || repeat('2', 27);
  listing_a uuid;
  listing_old uuid;
  alert_a uuid;
  alert_old uuid;
  n bigint;
  j jsonb;
  st text;
  ok_flag boolean;
  v_consent timestamptz;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'h4a-text-rls-admin@rls.test'), (agent_a, 'h4a-text-rls-agent@rls.test'),
                 (viewer_a, 'h4a-text-rls-viewer@rls.test'), (admin_b, 'h4a-text-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'Text RLS A', 'h4a-text-rls-test-a', 'real_estate', true),
           (ws_b, 'Text RLS B', 'h4a-text-rls-test-b', 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_a, viewer_a, 'viewer'), (ws_b, admin_b, 'admin');
    insert into public.h4a_inbound_addresses (workspace_id, token_hash, token_hint)
    values (ws_a, encode(extensions.digest(token_a, 'sha256'), 'hex'), 'aaaa'),
           (ws_b, encode(extensions.digest(token_b, 'sha256'), 'hex'), 'bbbb');
    insert into public.h4a_listings (workspace_id, origin, source_label, address, street_key)
    values (ws_a, 'manual', 'Test', '1 Text St', '1 text st') returning id into listing_a;
    insert into public.h4a_listings (workspace_id, origin, source_label, address, street_key)
    values (ws_a, 'manual', 'Test', '2 Old St', '2 old st') returning id into listing_old;
    insert into public.h4a_alerts (workspace_id, listing_id, score, threshold)
    values (ws_a, listing_a, 88, 70) returning id into alert_a;
    insert into public.h4a_alerts (workspace_id, listing_id, score, threshold, created_at)
    values (ws_a, listing_old, 90, 70, now() - interval '1 hour') returning id into alert_old;

    -- Opting in: only for yourself.
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    insert into public.h4a_alert_text_prefs (workspace_id, user_id, enabled, phone, quiet_hours)
    values (ws_a, agent_a, true, '+15593490869', false);
    select consent_at into v_consent from public.h4a_alert_text_prefs where workspace_id = ws_a and user_id = agent_a;
    results := results || jsonb_build_object('test', 'an agent can opt themselves in, and consent time is stamped', 'passed', v_consent is not null, 'detail', v_consent);

    begin
      update public.h4a_alert_text_prefs set consent_at = now() - interval '1 year' where user_id = agent_a;
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'nobody can back-date consent', 'passed', ok_flag, 'detail', null);

    begin
      insert into public.h4a_alert_text_prefs (workspace_id, user_id, enabled, phone)
      values (ws_a, viewer_a, true, '+16195550100');
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'nobody can opt someone else in', 'passed', ok_flag, 'detail', null);

    perform set_config('request.jwt.claims', json_build_object('sub', viewer_a, 'role', 'authenticated')::text, true);
    begin
      insert into public.h4a_alert_text_prefs (workspace_id, user_id, enabled) values (ws_a, viewer_a, true);
      ok_flag := false;
    exception when check_violation then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'turning texts on needs a number', 'passed', ok_flag, 'detail', null);
    begin
      insert into public.h4a_alert_text_prefs (workspace_id, user_id, enabled, phone) values (ws_a, viewer_a, true, '619-555-0100');
      ok_flag := false;
    exception when check_violation then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'the number must be a full +1 number', 'passed', ok_flag, 'detail', null);
    -- a viewer may still opt in to texts (they can read alerts)
    insert into public.h4a_alert_text_prefs (workspace_id, user_id, enabled, phone) values (ws_a, viewer_a, false, '+16195550101');
    select count(*) into n from public.h4a_alert_text_prefs where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'people only see their own setting', 'passed', n = 1, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.h4a_alert_text_prefs where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'even an admin can''t see others'' numbers', 'passed', n = 0, 'detail', n);
    update public.h4a_alert_text_prefs set enabled = false where user_id = agent_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an admin can''t switch someone else off', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    begin
      insert into public.h4a_alert_text_prefs (workspace_id, user_id, enabled, phone) values (ws_a, admin_b, true, '+16195550102');
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'an outsider can''t sign up for another business''s alerts', 'passed', ok_flag, 'detail', null);

    -- Who gets texted.
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    j := public.h4a_alert_text_targets(ws_a, array[alert_a]);
    results := results || jsonb_build_object('test', 'no texting number set: nobody is texted', 'passed', j ->> 'status' = 'no_sender', 'detail', j ->> 'status');

    perform set_config('role', 'postgres', true);
    insert into public.sms_settings (workspace_id, enabled, from_number) values (ws_a, false, '+19412190121');
    perform set_config('role', 'authenticated', true);

    j := public.h4a_alert_text_targets(ws_a, array[alert_a, alert_old]);
    results := results || jsonb_build_object('test', 'with a number: only opted-in people, at their own number', 'passed',
      j ->> 'status' = 'ok' and jsonb_array_length(j -> 'recipients') = 1
        and j -> 'recipients' -> 0 ->> 'phone' = '+15593490869' and (j ->> 'alert_count')::int = 1
        and j ->> 'from' = '+19412190121',
      'detail', j);
    j := public.h4a_alert_text_targets(ws_a, array[alert_old]);
    results := results || jsonb_build_object('test', 'old alerts never trigger a text', 'passed', j ->> 'status' = 'none', 'detail', j ->> 'status');

    perform set_config('request.jwt.claims', json_build_object('sub', viewer_a, 'role', 'authenticated')::text, true);
    begin
      perform public.h4a_alert_text_targets(ws_a, array[alert_a]);
      st := 'ran';
    exception when others then st := sqlstate;
    end;
    results := results || jsonb_build_object('test', 'a viewer can''t look up who gets texted', 'passed', st = '42501', 'detail', st);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    begin
      perform public.h4a_alert_text_targets(ws_a, array[alert_a]);
      st := 'ran';
    exception when others then st := sqlstate;
    end;
    results := results || jsonb_build_object('test', 'another business can''t look them up', 'passed', st = '42501', 'detail', st);

    -- The forwarded-email path (no session, workspace token).
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    begin
      perform public.h4a_alert_text_targets(ws_a, array[alert_a]);
      st := 'ran';
    exception when others then st := sqlstate;
    end;
    results := results || jsonb_build_object('test', 'the signed-in lookup is closed to the public', 'passed', st = '42501', 'detail', st);
    j := public.h4a_inbound_alert_text_targets(token_a, array[alert_a]);
    results := results || jsonb_build_object('test', 'the forwarding token finds the same people', 'passed',
      j ->> 'status' = 'ok' and jsonb_array_length(j -> 'recipients') = 1, 'detail', j ->> 'status');
    j := public.h4a_inbound_alert_text_targets(token_b, array[alert_a]);
    results := results || jsonb_build_object('test', 'another business''s token can''t reach these alerts', 'passed', j ->> 'status' = 'none', 'detail', j ->> 'status');
    begin
      perform public.h4a_inbound_alert_text_targets('wrong' || repeat('x', 27), array[alert_a]);
      st := 'ran';
    exception when others then st := sqlstate;
    end;
    results := results || jsonb_build_object('test', 'a wrong token is refused', 'passed', st = '42501', 'detail', st);

    -- The log.
    begin
      perform public.h4a_inbound_alert_text_log(token_a, viewer_a, 1, 'sent', null, 'SM1');
      st := 'ran';
    exception when others then st := sqlstate;
    end;
    results := results || jsonb_build_object('test', 'nobody can be logged as texted unless they opted in', 'passed', st = 'PT404', 'detail', st);
    perform public.h4a_inbound_alert_text_log(token_a, agent_a, 1, 'sent', null, 'SM1');
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    perform public.h4a_alert_text_log(ws_a, agent_a, 2, 'skipped', 'Quiet hours', null);
    select count(*) into n from public.h4a_alert_texts where workspace_id = ws_a and to_number = '+15593490869';
    results := results || jsonb_build_object('test', 'each text is logged at the opted-in number; admins see the log', 'passed', n = 2, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.h4a_alert_texts where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'people see their own texts', 'passed', n = 2, 'detail', n);
    perform set_config('request.jwt.claims', json_build_object('sub', viewer_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.h4a_alert_texts where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'but not other people''s', 'passed', n = 0, 'detail', n);
    begin
      insert into public.h4a_alert_texts (workspace_id, user_id, to_number, alert_count, status)
      values (ws_a, viewer_a, '+16195550101', 1, 'sent');
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'nobody writes the log directly', 'passed', ok_flag, 'detail', null);

    -- Only current team members; at most 20 texts a day.
    perform set_config('role', 'postgres', true);
    insert into public.h4a_alert_text_prefs (workspace_id, user_id, enabled, phone) values (ws_a, admin_b, true, '+16195550103');
    j := app_private.h4a_alert_text_targets(ws_a, array[alert_a]);
    results := results || jsonb_build_object('test', 'someone who isn''t on the team never gets texts', 'passed',
      jsonb_array_length(j -> 'recipients') = 1 and j -> 'recipients' -> 0 ->> 'user_id' = agent_a::text, 'detail', j -> 'recipients');
    insert into public.h4a_alert_texts (workspace_id, user_id, to_number, alert_count, status)
    select ws_a, agent_a, '+15593490869', 1, 'sent' from generate_series(1, 19);
    j := app_private.h4a_alert_text_targets(ws_a, array[alert_a]);
    results := results || jsonb_build_object('test', 'no more than 20 texts a day per person', 'passed',
      jsonb_array_length(j -> 'recipients') = 0, 'detail', j -> 'recipients');

    raise exception using errcode = 'RLSOK', message = 'rolling back text alert RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'h4a-text-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-text-rls-%@rls.test') as leftover_users
from pg_temp.h4a_deal_text_alerts_rls_suite();
