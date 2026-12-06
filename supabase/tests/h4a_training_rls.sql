-- =============================================================================
-- Training section (ADR-047) RLS suite.
--
-- Throwaway users/workspaces in a subtransaction that is ALWAYS rolled back.
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_training_rls.sql
--
-- Covers: only owners/admins add, change or remove videos; agents/viewers read
-- "everyone" videos but not "admins" ones; people mark/unmark only their own views,
-- never on a hidden video or in another workspace; admins see who watched, others see
-- only their own; another workspace and anon see nothing.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_training_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_training_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $tr$
declare
  results jsonb := '[]'::jsonb;
  adm uuid := 'aaaaaaaa-0000-4000-a000-0000000008a0';
  agt uuid := 'aaaaaaaa-0000-4000-a000-0000000008a1';
  vwr uuid := 'aaaaaaaa-0000-4000-a000-0000000008a2';
  outsider uuid := 'bbbbbbbb-0000-4000-a000-0000000008a0';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000008a1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000008a1';
  v_all uuid := 'aaaaaaaa-2222-4000-a000-0000000008a1';
  v_adm uuid := 'aaaaaaaa-2222-4000-a000-0000000008a2';
  n bigint;
begin
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (adm, 'h4a-tr-rls-adm@rls.test'), (agt, 'h4a-tr-rls-agt@rls.test'),
                 (vwr, 'h4a-tr-rls-vwr@rls.test'), (outsider, 'h4a-tr-rls-out@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'TR RLS A', 'h4a-tr-rls-test-a', 'construction', true),
           (ws_b, 'TR RLS B', 'h4a-tr-rls-test-b', 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, adm, 'admin'), (ws_a, agt, 'agent'), (ws_a, vwr, 'viewer'), (ws_b, outsider, 'owner');

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    insert into public.training_videos (id, workspace_id, section, title, youtube_id, audience)
    values (v_all, ws_a, 'Getting started', 'Sign in', 'dQw4w9WgXcQ', 'everyone'),
           (v_adm, ws_a, 'Settings', 'Invite your team', 'abcdefghijk', 'admins');
    results := results || jsonb_build_object('test', 'an admin adds videos', 'passed', true, 'detail', null);
    begin
      insert into public.training_videos (workspace_id, section, title, youtube_id)
      values (ws_a, 'Getting started', 'Bad id', 'not a youtube id');
      results := results || jsonb_build_object('test', 'a bad YouTube id is refused', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'a bad YouTube id is refused', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    insert into public.training_views (workspace_id, video_id) values (ws_a, v_adm);

    perform set_config('request.jwt.claims', json_build_object('sub', agt, 'role', 'authenticated')::text, true);
    select count(*) into n from public.training_videos;
    results := results || jsonb_build_object('test', 'an agent sees only everyone videos', 'passed', n = 1, 'detail', n);
    begin
      insert into public.training_videos (workspace_id, section, title, youtube_id)
      values (ws_a, 'Getting started', 'Sneaky', 'abcdefghijx');
      results := results || jsonb_build_object('test', 'an agent can''t add videos', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'an agent can''t add videos', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    update public.training_videos set title = 'Changed' where id = v_all;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t change videos', 'passed', n = 0, 'detail', n);
    delete from public.training_videos where id = v_all;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an agent can''t remove videos', 'passed', n = 0, 'detail', n);
    insert into public.training_views (workspace_id, video_id) values (ws_a, v_all);
    results := results || jsonb_build_object('test', 'an agent marks a video watched', 'passed', true, 'detail', null);
    begin
      insert into public.training_views (workspace_id, video_id) values (ws_a, v_adm);
      results := results || jsonb_build_object('test', 'not on an admins-only video', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'not on an admins-only video', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    begin
      insert into public.training_views (workspace_id, video_id, user_id) values (ws_a, v_all, vwr);
      results := results || jsonb_build_object('test', 'not for someone else', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'not for someone else', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    select count(*) into n from public.training_views;
    results := results || jsonb_build_object('test', 'an agent sees only their own views', 'passed', n = 1, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', vwr, 'role', 'authenticated')::text, true);
    insert into public.training_views (workspace_id, video_id) values (ws_a, v_all);
    results := results || jsonb_build_object('test', 'a viewer marks a video watched', 'passed', true, 'detail', null);
    delete from public.training_views where user_id = agt;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'a viewer can''t unmark someone else', 'passed', n = 0, 'detail', n);
    delete from public.training_views where user_id = vwr;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'a viewer unmarks their own', 'passed', n = 1, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    select count(*) into n from public.training_views;
    results := results || jsonb_build_object('test', 'an admin sees who watched', 'passed', n = 2, 'detail', n);
    update public.training_videos set title = 'Sign in (new)' where id = v_all;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'an admin changes a video', 'passed', n = 1, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', outsider, 'role', 'authenticated')::text, true);
    select count(*) into n from public.training_videos;
    results := results || jsonb_build_object('test', 'another workspace sees no videos', 'passed', n = 0, 'detail', n);
    select count(*) into n from public.training_views;
    results := results || jsonb_build_object('test', 'another workspace sees no views', 'passed', n = 0, 'detail', n);
    begin
      insert into public.training_views (workspace_id, video_id) values (ws_a, v_all);
      results := results || jsonb_build_object('test', 'another workspace can''t mark', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'another workspace can''t mark', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    begin
      insert into public.training_videos (workspace_id, section, title, youtube_id)
      values (ws_a, 'Getting started', 'Cross', 'abcdefghijz');
      results := results || jsonb_build_object('test', 'another workspace can''t add videos', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'another workspace can''t add videos', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    begin
      select count(*) into n from public.training_videos;
      results := results || jsonb_build_object('test', 'anon sees no videos', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon sees no videos', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    raise exception using errcode = 'RLSOK', message = 'rolling back training RLS fixtures';
  exception
    when sqlstate 'RLSOK' then
      null;
  end;

  return query
  select x.ord, x.val ->> 'test', (x.val ->> 'passed')::boolean, x.val ->> 'detail'
  from jsonb_array_elements(results) with ordinality as x(val, ord)
  order by x.ord;
end;
$tr$;

select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed,
  coalesce(string_agg(test_name || ': ' || coalesce(info, ''), E'\n') filter (where not ok), '') as failures,
  (select count(*) from public.workspaces where slug like 'h4a-tr-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-tr-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_training_rls_suite();
