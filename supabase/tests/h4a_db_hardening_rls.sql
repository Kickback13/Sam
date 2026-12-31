-- H4A database hardening (ADR-068): signed-out callers can run only the public
-- functions meant for them, and the advisor's missing indexes exist.
-- Catalog checks plus one call as anon; creates no rows.
create or replace function pg_temp.h4a_db_hardening_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $sq$
declare
  results jsonb := '[]'::jsonb;
  f text;
  extra text;
  signed_in_only text[] := array[
    'public.accept_network_invite(text, text)',
    'public.my_networks()',
    'public.receptionist_create_token(uuid)',
    'public.ghl_connection(uuid)',
    'public.ghl_save_connection(uuid, text, text, text)',
    'public.ghl_disconnect(uuid)',
    'public.ghl_record_error(uuid, text)'
  ];
  -- Public entry points that must work without a session (forms, booking, webhooks, invites).
  public_ok text[] := array[
    'booking_feed', 'booking_public_book', 'booking_public_page', 'booking_public_slots',
    'booking_public_sms_optin', 'get_invite', 'get_network_invite',
    'h4a_inbound_alert_text_log', 'h4a_inbound_alert_text_targets', 'h4a_inbound_ingest',
    'h4a_inbound_receive', 'h4a_inbound_save_scores', 'h4a_inbound_set_alert_email_status',
    'h4a_inbound_update_email', 'network_brand', 'network_business_type',
    'outreach_unsubscribe', 'outreach_unsubscribe_info', 'receptionist_ai_book',
    'receptionist_ai_slots', 'receptionist_ai_transfer_start', 'receptionist_call_lead', 'receptionist_config',
    'receptionist_digest_claim', 'receptionist_digest_finish', 'receptionist_hot_alert_claim',
    'receptionist_hot_alert_finish', 'receptionist_record_call',
    'receptionist_transfer_update', 'sms_receive', 'sms_status', 'web_form_public',
    'web_form_submit'
  ];
begin
  foreach f in array signed_in_only loop
    results := results || jsonb_build_object(
      'test', f || ': signed-in only',
      'passed', not has_function_privilege('anon', f::regprocedure, 'execute')
                and has_function_privilege('authenticated', f::regprocedure, 'execute'),
      'detail', format('anon=%s authenticated=%s',
        has_function_privilege('anon', f::regprocedure, 'execute'),
        has_function_privilege('authenticated', f::regprocedure, 'execute')));
  end loop;

  select string_agg(p.proname, ', ' order by p.proname) into extra
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
    and has_function_privilege('anon', p.oid, 'execute')
    and p.proname not like 'azh\_%'
    and not (p.proname = any (public_ok));
  results := results || jsonb_build_object(
    'test', 'no other Housing4All SECURITY DEFINER function is open to signed-out callers',
    'passed', extra is null, 'detail', coalesce(extra, 'none'));

  results := results || jsonb_build_object(
    'test', 'outreach_enrollments (workspace_id, sequence_id) is indexed',
    'passed', to_regclass('public.outreach_enrollments_ws_sequence_idx') is not null, 'detail', null);
  results := results || jsonb_build_object(
    'test', 'training_videos (created_by) is indexed',
    'passed', to_regclass('public.training_videos_created_by_idx') is not null, 'detail', null);

  begin
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    begin
      perform public.my_networks();
      results := results || jsonb_build_object('test', 'anon calling my_networks is refused', 'passed', false, 'detail', 'ran');
    exception when others then
      results := results || jsonb_build_object('test', 'anon calling my_networks is refused', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    raise exception using errcode = 'RLSOK', message = 'reset role';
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
  0::bigint as leftover_workspaces,
  0::bigint as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_db_hardening_suite();
