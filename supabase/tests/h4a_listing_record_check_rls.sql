-- =============================================================================
-- Housing4All RLS suite: listing record checks (ADR-072).
--
-- Throwaway users/workspaces in a subtransaction that is ALWAYS rolled back,
-- impersonation through `authenticated` / `anon`. Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_listing_record_check_rls.sql
--
-- Covers: a writer logs a pull for a listing in their workspace and it counts
-- against the monthly limit; a pull needs exactly one subject (property or
-- listing); a listing from another workspace is refused; viewers can't log;
-- B can't read A's listing pulls; anon reads nothing; deleting the listing
-- removes its pulls.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_listing_record_check_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_listing_record_check_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $lr$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000072a0';
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000072a1';
  viewer_a uuid := 'aaaaaaaa-0000-4000-a000-0000000072a2';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000072b0';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000072a1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000072b1';
  listing_a uuid;
  listing_b uuid;
  prop_a uuid;
  n bigint;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (admin_a, 'h4a-lr-rls-admin@rls.test'), (agent_a, 'h4a-lr-rls-agent@rls.test'),
                 (viewer_a, 'h4a-lr-rls-viewer@rls.test'), (admin_b, 'h4a-lr-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'LR RLS A', 'h4a-lr-rls-test-a', 'real_estate', true),
           (ws_b, 'LR RLS B', 'h4a-lr-rls-test-b', 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, admin_a, 'admin'), (ws_a, agent_a, 'agent'), (ws_a, viewer_a, 'viewer'), (ws_b, admin_b, 'admin');
    insert into public.h4a_listings (workspace_id, origin, source_label, address, city, zip, street_key)
    values (ws_a, 'manual', 'RLS test', '1 Listing St', 'San Diego', '92104', '1 listing st') returning id into listing_a;
    insert into public.h4a_listings (workspace_id, origin, source_label, address, city, zip, street_key)
    values (ws_b, 'manual', 'RLS test', '2 Listing St', 'San Diego', '92104', '2 listing st') returning id into listing_b;
    insert into public.properties (workspace_id, address, zip) values (ws_a, '3 Test St', '92104') returning id into prop_a;
    insert into public.property_data_pulls (workspace_id, listing_id, kind, status, fetched_by)
    values (ws_b, listing_b, 'record', 'found', admin_b);

    -- admin connects RentCast with a limit of 5 (the key goes to Vault)
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    perform public.data_api_save_key(ws_a, 'rc-test-key-0123456789abcdef', 5);

    -- ---------- agent logs a listing check ----------
    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    insert into public.property_data_pulls (workspace_id, listing_id, kind, status) values (ws_a, listing_a, 'record', 'found');
    select count(*) into n from public.property_data_pulls where workspace_id = ws_a and listing_id = listing_a;
    results := results || jsonb_build_object('test', 'a writer logs a pull for a listing', 'passed', n = 1, 'detail', n);
    select used into n from public.data_api_usage(ws_a);
    results := results || jsonb_build_object('test', 'listing checks count against the monthly limit', 'passed', n = 1, 'detail', n);
    begin
      insert into public.property_data_pulls (workspace_id, kind, status) values (ws_a, 'record', 'found');
      results := results || jsonb_build_object('test', 'a pull needs a property or a listing', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'a pull needs a property or a listing', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      insert into public.property_data_pulls (workspace_id, property_id, listing_id, kind, status)
      values (ws_a, prop_a, listing_a, 'record', 'found');
      results := results || jsonb_build_object('test', 'a pull can''t have both a property and a listing', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'a pull can''t have both a property and a listing', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      insert into public.property_data_pulls (workspace_id, listing_id, kind, status) values (ws_a, listing_b, 'record', 'found');
      results := results || jsonb_build_object('test', 'a listing from another workspace is refused', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'a listing from another workspace is refused', 'passed', sqlstate = '23503', 'detail', sqlstate);
    end;
    select count(*) into n from public.property_data_pulls where listing_id = listing_b;
    results := results || jsonb_build_object('test', 'A cannot read B''s listing pulls', 'passed', n = 0, 'detail', n);

    -- ---------- viewer ----------
    perform set_config('request.jwt.claims', json_build_object('sub', viewer_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.property_data_pulls where listing_id = listing_a;
    results := results || jsonb_build_object('test', 'viewer reads the listing check', 'passed', n = 1, 'detail', n);
    begin
      insert into public.property_data_pulls (workspace_id, listing_id, kind, status) values (ws_a, listing_a, 'record', 'found');
      results := results || jsonb_build_object('test', 'viewer cannot log a check', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'viewer cannot log a check', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    -- ---------- anon ----------
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    begin
      select count(*) into n from public.property_data_pulls;
      results := results || jsonb_build_object('test', 'anon cannot read pulls', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon cannot read pulls', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    -- ---------- deleting the listing removes its pulls ----------
    perform set_config('role', 'postgres', true);
    delete from public.h4a_listings where id = listing_a;
    select count(*) into n from public.property_data_pulls where listing_id = listing_a;
    results := results || jsonb_build_object('test', 'deleting a listing removes its pulls', 'passed', n = 0, 'detail', n);

    raise exception using errcode = 'RLSOK', message = 'rolling back listing record check RLS fixtures';
  exception
    when sqlstate 'RLSOK' then
      null;
  end;

  return query
  select x.ord, x.val ->> 'test', (x.val ->> 'passed')::boolean, x.val ->> 'detail'
  from jsonb_array_elements(results) with ordinality as x(val, ord)
  order by x.ord;
end;
$lr$;

select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed,
  coalesce(string_agg(test_name || ': ' || info, E'\n') filter (where not ok), '') as failures,
  (select count(*) from public.workspaces where slug like 'h4a-lr-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-lr-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_listing_record_check_rls_suite();
