-- =============================================================================
-- H4A RLS suite: a seller's call becomes a New Deal (ADR-081).
--
-- Same pattern as the other suites (rolled-back fixtures, impersonation).
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_receptionist_ai_leads_rls.sql
--
-- Covers: off by default; an agent and another business can't switch it on; off means
-- no deal; a seller with an address becomes one deal in the first open stage, on a
-- property labeled "told to the AI receptionist", with the caller as seller and the
-- follow-up task's owner as the deal's owner; the same call twice is one deal; a second
-- caller about the same address joins the open deal; non-sellers, vague addresses,
-- construction businesses, another business's call and unknown tokens get nothing;
-- members see the link, anon sees nothing; it's in the audit log.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_receptionist_ai_leads_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_receptionist_ai_leads_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $rec$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000008a0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000008a1';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000008b1';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000008a1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000008b1';
  pipe_a uuid;
  stage_new uuid;
  token_a text;
  token_b text;
  call1 uuid;
  call2 uuid;
  call3 uuid;
  call_b uuid;
  deal1 uuid;
  deal2 uuid;
  v uuid;
  n bigint;
  t text;
  ok_flag boolean;
  seller jsonb := '{"caller_type": "seller", "address": "4120  Park Blvd", "zip": "92103", "units": "6", "city": "San Diego"}';
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'h4a-ailead-rls-admin@rls.test'), (agent_a, 'h4a-ailead-rls-agent@rls.test'),
                 (admin_b, 'h4a-ailead-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'AI Leads RLS A', 'h4a-ailead-rls-test-a', 'real_estate', true),
           (ws_b, 'AI Leads RLS B', 'h4a-ailead-rls-test-b', 'construction', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_b, admin_b, 'admin');
    insert into public.pipelines (workspace_id, name, kind, position, is_default)
    values (ws_a, 'Acquisitions', 'acquisition', 0, true) returning id into pipe_a;
    insert into public.pipeline_stages (workspace_id, pipeline_id, name, position, is_lost)
    values (ws_a, pipe_a, 'Lost', 0, true);
    insert into public.pipeline_stages (workspace_id, pipeline_id, name, position)
    values (ws_a, pipe_a, 'New Deal', 1) returning id into stage_new;
    insert into public.pipeline_stages (workspace_id, pipeline_id, name, position)
    values (ws_a, pipe_a, 'Qualified', 2);
    insert into public.receptionist_routes (workspace_id, name, keywords, is_default, assignee_user_id)
    values (ws_a, 'Acquisitions', '{}', true, agent_a);

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    insert into public.receptionist_settings (workspace_id, enabled) values (ws_a, true);
    select count(*) into n from public.receptionist_settings where workspace_id = ws_a and not ai_leads;
    results := results || jsonb_build_object('test', 'calls don''t become deals until someone turns it on', 'passed', n = 1, 'detail', n);
    token_a := public.receptionist_create_token(ws_a);

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ai_leads = true where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t turn it on', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    update public.receptionist_settings set ai_leads = true where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'another business can''t turn it on', 'passed', n = 0, 'detail', n);
    insert into public.receptionist_settings (workspace_id, enabled, ai_leads) values (ws_b, true, true);
    token_b := public.receptionist_create_token(ws_b);

    -- ---------- the webhook (anon + token) ----------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    call1 := public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'elevenlabs', 'provider_call_id', 'conv-lead-1', 'from_number', '+16195550301',
      'outcome', 'answered_by_ai', 'caller_name', 'Sally Seller',
      'summary', 'Owner of a 6-unit building on Park Blvd wants to sell this spring.'));
    v := public.receptionist_call_lead(token_a, call1, seller);
    results := results || jsonb_build_object('test', 'switched off: no deal', 'passed', v is null, 'detail', v);

    perform set_config('role', 'postgres', true);
    update public.receptionist_settings set ai_leads = true where workspace_id = ws_a;
    perform set_config('role', 'anon', true);

    deal1 := public.receptionist_call_lead(token_a, call1, seller);
    results := results || jsonb_build_object('test', 'on: a seller with an address becomes a deal', 'passed', deal1 is not null, 'detail', deal1);
    v := public.receptionist_call_lead(token_a, call1, seller);
    results := results || jsonb_build_object('test', 'the same call twice is still one deal', 'passed', v = deal1, 'detail', v);

    call2 := public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'elevenlabs', 'provider_call_id', 'conv-lead-2', 'from_number', '+16195550302',
      'outcome', 'answered_by_ai', 'caller_name', 'Pat Partner'));
    deal2 := public.receptionist_call_lead(token_a, call2,
      '{"caller_type": "seller", "address": "4120 park blvd", "zip": "92103"}');
    results := results || jsonb_build_object('test', 'a second caller about the same address joins the open deal', 'passed', deal2 = deal1, 'detail', deal2);

    call3 := public.receptionist_record_call(token_a, jsonb_build_object(
      'provider', 'elevenlabs', 'provider_call_id', 'conv-lead-3', 'from_number', '+16195550303',
      'outcome', 'answered_by_ai'));
    v := public.receptionist_call_lead(token_a, call3, '{"caller_type": "buyer", "address": "77 Elm St"}');
    results := results || jsonb_build_object('test', 'a buyer is not a seller lead', 'passed', v is null, 'detail', v);
    v := public.receptionist_call_lead(token_a, call3, '{"caller_type": "seller", "address": "near the park"}');
    results := results || jsonb_build_object('test', 'an address without a street number is too vague', 'passed', v is null, 'detail', v);

    call_b := public.receptionist_record_call(token_b, jsonb_build_object(
      'provider', 'elevenlabs', 'provider_call_id', 'conv-lead-b', 'from_number', '+17605550304',
      'outcome', 'answered_by_ai'));
    v := public.receptionist_call_lead(token_b, call_b, seller);
    results := results || jsonb_build_object('test', 'a construction business gets no seller deals', 'passed', v is null, 'detail', v);
    v := public.receptionist_call_lead(token_a, call_b, seller);
    results := results || jsonb_build_object('test', 'one business''s token can''t touch another''s call', 'passed', v is null, 'detail', v);

    begin
      perform public.receptionist_call_lead(repeat('0', 48), call1, seller);
      ok_flag := false;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'an unknown token is refused', 'passed', ok_flag, 'detail', null);

    begin
      select count(*) into n from public.deals;
      ok_flag := n = 0;
    exception when insufficient_privilege then ok_flag := true;
    end;
    results := results || jsonb_build_object('test', 'anon can''t read deals', 'passed', ok_flag, 'detail', null);

    -- ---------- what landed (members of A) ----------
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.deals d
     where d.workspace_id = ws_a and d.id = deal1 and d.stage_id = stage_new and d.pipeline_id = pipe_a
       and d.title = 'Seller call: 4120 Park Blvd' and d.units = 6 and d.source = 'AI receptionist'
       and d.assigned_to = agent_a and d.notes like 'Owner of a 6-unit building%';
    results := results || jsonb_build_object('test', 'the deal: first open stage, address title, units, owner = follow-up owner, call summary as notes', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.deals where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'one deal in all', 'passed', n = 1, 'detail', n);
    select p.field_sources -> 'address' ->> 'label' into t
      from public.properties p join public.deals d on d.property_id = p.id
     where d.id = deal1 and p.address = '4120 Park Blvd' and p.zip = '92103' and p.units = 6
       and p.field_sources -> 'units' ->> 'source' = 'receptionist' and 'receptionist' = any(p.tags);
    results := results || jsonb_build_object('test', 'the property says where its numbers came from', 'passed',
      t = 'Told to the AI receptionist by the caller', 'detail', t);
    select count(*) into n from public.properties where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'no duplicate property for the same address', 'passed', n = 1, 'detail', n);
    select count(*) into n from public.deal_contacts dc
      join public.contacts c on c.id = dc.contact_id
     where dc.deal_id = deal1 and dc.role = 'Seller' and c.full_name in ('Sally Seller', 'Pat Partner');
    results := results || jsonb_build_object('test', 'both callers are on the deal as sellers', 'passed', n = 2, 'detail', n);
    select count(*) into n from public.receptionist_calls where workspace_id = ws_a and deal_id = deal1;
    results := results || jsonb_build_object('test', 'members see both calls linked to the deal', 'passed', n = 2, 'detail', n);
    select count(*) into n from public.deal_stage_history where deal_id = deal1 and to_stage_id = stage_new;
    results := results || jsonb_build_object('test', 'it starts the usual stage history', 'passed', n = 1, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.deals where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'another business can''t see the deal', 'passed', n = 0, 'detail', n);

    perform set_config('role', 'postgres', true);
    select count(*) into n from public.audit_log where workspace_id = ws_a and entity_id = deal1
       and action in ('receptionist.ai_lead_created', 'receptionist.ai_lead_joined');
    results := results || jsonb_build_object('test', 'created and joined are in the audit log', 'passed', n = 2, 'detail', n);

    raise exception using errcode = 'RLSOK', message = 'rolling back AI leads RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'h4a-ailead-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-ailead-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_receptionist_ai_leads_rls_suite();
