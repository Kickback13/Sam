-- =============================================================================
-- Housing4All Track (work item 8, ADR-062) RLS suite: outreach templates library.
--
-- Throwaway users/workspaces in a subtransaction that is ALWAYS rolled back.
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_outreach_templates_rls.sql
--
-- Covers: writers add, edit and archive templates; viewers only read; other
-- workspaces and anon see nothing; authorship is the caller's; channel and
-- workspace can't be changed; length limits per channel; templates can only be
-- archived, never removed.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_outreach_templates_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_outreach_templates_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $sq$
declare
  results jsonb := '[]'::jsonb;
  agent_a uuid := 'aaaaaaaa-0000-4000-a000-0000000008e1';
  viewer_a uuid := 'aaaaaaaa-0000-4000-a000-0000000008e2';
  admin_b uuid := 'bbbbbbbb-0000-4000-a000-0000000008e0';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000008e1';
  ws_b uuid := 'bbbbbbbb-1111-4000-a000-0000000008e1';
  t_email uuid;
  t_sms uuid;
  n bigint;
  t text;
begin
  begin
    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    select u.id, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', u.email, '', now(), '{}', '{}', now(), now()
    from (values (agent_a, 'h4a-tpl-rls-agent@rls.test'), (viewer_a, 'h4a-tpl-rls-viewer@rls.test'),
                 (admin_b, 'h4a-tpl-rls-b@rls.test')) as u(id, email);
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'TPL RLS A', 'h4a-tpl-rls-test-a', 'real_estate', true),
           (ws_b, 'TPL RLS B', 'h4a-tpl-rls-test-b', 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role)
    values (ws_a, agent_a, 'agent'), (ws_a, viewer_a, 'viewer'), (ws_b, admin_b, 'admin');

    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', viewer_a, 'role', 'authenticated')::text, true);
    begin
      insert into public.outreach_templates (workspace_id, name, channel, body) values (ws_a, 'Nope', 'sms', 'Hi');
      results := results || jsonb_build_object('test', 'viewer cannot add templates', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'viewer cannot add templates', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', agent_a, 'role', 'authenticated')::text, true);
    insert into public.outreach_templates (workspace_id, name, channel, subject, body)
    values (ws_a, 'Owner intro', 'email', 'Your building', 'Hi {first_name}, …') returning id into t_email;
    insert into public.outreach_templates (workspace_id, name, channel, body)
    values (ws_a, 'Quick check-in', 'sms', 'Hi {first_name}, this is {my_name}.') returning id into t_sms;
    select count(*) into n from public.outreach_templates where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'writers add templates', 'passed', n = 2, 'detail', n);
    select coalesce(created_by::text, 'null') || '/' || coalesce(updated_by::text, 'null') into t
    from public.outreach_templates where id = t_sms;
    results := results || jsonb_build_object('test', 'author defaults to the caller', 'passed', t = agent_a::text || '/' || agent_a::text, 'detail', t);
    begin
      insert into public.outreach_templates (workspace_id, name, channel, body, created_by, updated_by)
      values (ws_a, 'Forged', 'sms', 'Hi', viewer_a, viewer_a);
      results := results || jsonb_build_object('test', 'templates are authored by the caller', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'templates are authored by the caller', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    begin
      insert into public.outreach_templates (workspace_id, name, channel, body) values (ws_a, 'Long', 'sms', repeat('x', 1601));
      results := results || jsonb_build_object('test', 'text templates are capped at 1,600 characters', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'text templates are capped at 1,600 characters', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      insert into public.outreach_templates (workspace_id, name, channel, body) values (ws_a, 'Long', 'linkedin', repeat('x', 8001));
      results := results || jsonb_build_object('test', 'LinkedIn templates are capped at 8,000 characters', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'LinkedIn templates are capped at 8,000 characters', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      insert into public.outreach_templates (workspace_id, name, channel, subject, body) values (ws_a, 'Subj', 'letter', 'Hi', 'Dear {first_name}');
      results := results || jsonb_build_object('test', 'only email templates have a subject', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'only email templates have a subject', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      insert into public.outreach_templates (workspace_id, name, channel, body) values (ws_a, 'Fax', 'fax', 'Hi');
      results := results || jsonb_build_object('test', 'unknown channels are refused', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'unknown channels are refused', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;

    update public.outreach_templates set body = 'Hi {first_name}, quick question.', updated_by = agent_a where id = t_sms;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'writers edit templates', 'passed', n = 1, 'detail', n);
    begin
      update public.outreach_templates set body = 'x', updated_by = viewer_a where id = t_sms;
      results := results || jsonb_build_object('test', 'edits are signed by the caller', 'passed', false, 'detail', 'updated');
    exception when others then
      results := results || jsonb_build_object('test', 'edits are signed by the caller', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    begin
      update public.outreach_templates set channel = 'email' where id = t_sms;
      results := results || jsonb_build_object('test', 'a template''s channel can''t change', 'passed', false, 'detail', 'updated');
    exception when others then
      results := results || jsonb_build_object('test', 'a template''s channel can''t change', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    begin
      update public.outreach_templates set workspace_id = ws_b where id = t_sms;
      results := results || jsonb_build_object('test', 'a template can''t move workspace', 'passed', false, 'detail', 'updated');
    exception when others then
      results := results || jsonb_build_object('test', 'a template can''t move workspace', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    update public.outreach_templates set archived_at = now(), updated_by = agent_a where id = t_email;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'writers archive templates', 'passed', n = 1, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', viewer_a, 'role', 'authenticated')::text, true);
    select count(*) into n from public.outreach_templates where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'viewer reads templates', 'passed', n = 2, 'detail', n);
    update public.outreach_templates set name = 'Hijack', updated_by = viewer_a where id = t_sms;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'viewer cannot edit templates', 'passed', n = 0, 'detail', n);

    perform set_config('request.jwt.claims', json_build_object('sub', admin_b, 'role', 'authenticated')::text, true);
    select count(*) into n from public.outreach_templates where workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'B cannot see A''s templates', 'passed', n = 0, 'detail', n);
    update public.outreach_templates set name = 'Hijack', updated_by = admin_b where workspace_id = ws_a;
    get diagnostics n = row_count;
    results := results || jsonb_build_object('test', 'B cannot change A''s templates', 'passed', n = 0, 'detail', n);
    begin
      insert into public.outreach_templates (workspace_id, name, channel, body) values (ws_a, 'Hijack', 'sms', 'Hi');
      results := results || jsonb_build_object('test', 'B cannot add templates to A', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'B cannot add templates to A', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    perform set_config('role', 'postgres', true);
    select coalesce(string_agg(privilege_type, ',' order by privilege_type), '') into t
    from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'outreach_templates'
      and grantee in ('authenticated', 'anon') and privilege_type not in ('SELECT', 'INSERT', 'UPDATE');
    results := results || jsonb_build_object('test', 'templates can only be archived, never removed', 'passed', t = '', 'detail', t);

    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    begin
      select count(*) into n from public.outreach_templates;
      results := results || jsonb_build_object('test', 'anon cannot read templates', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon cannot read templates', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    raise exception using errcode = 'RLSOK', message = 'rolling back templates RLS fixtures';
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
  (select count(*) from public.workspaces where slug like 'h4a-tpl-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-tpl-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_outreach_templates_rls_suite();
