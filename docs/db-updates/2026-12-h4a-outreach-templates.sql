-- Housing4All: outreach templates library (ADR-062), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- one new table with its own access rules. Removes no rows. The word "delete" appears only in
-- "on delete cascade / set null" foreign-key rules on the new table.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261227010000') then raise exception 'Outreach templates update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261226010000') then raise exception 'Apply the deal alert texts update (20261226010000) first'; end if; end $$;

-- =============================================================================
-- Housing4All Track (work item 8, ADR-062): outreach templates library.
--
--   outreach_templates   saved message templates per workspace: email, text, letter
--                        or LinkedIn. Merge fields ({first_name}, …) are kept as text.
--
-- Members read; writers (owner/admin/agent) add and change. Nothing is ever removed:
-- a template is archived (archived_at) instead, so a past message can still be traced
-- to the wording it came from. Nothing here sends anything. Additive only.
-- =============================================================================

create table public.outreach_templates (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  channel text not null check (channel in ('email', 'sms', 'letter', 'linkedin')),
  subject text check (subject is null or char_length(subject) <= 200),
  body text not null check (char_length(btrim(body)) between 1 and 20000),
  archived_at timestamptz,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Texts stay within 10 segments; LinkedIn messages within LinkedIn's 8,000 characters.
  constraint outreach_templates_sms_len check (channel <> 'sms' or char_length(body) <= 1600),
  constraint outreach_templates_linkedin_len check (channel <> 'linkedin' or char_length(body) <= 8000),
  constraint outreach_templates_subject_email check (channel = 'email' or subject is null)
);
create index outreach_templates_ws_idx on public.outreach_templates (workspace_id, channel, name)
  where archived_at is null;
create index outreach_templates_created_by_idx on public.outreach_templates (created_by);
create index outreach_templates_updated_by_idx on public.outreach_templates (updated_by);
create trigger outreach_templates_updated_at before update on public.outreach_templates
  for each row execute function app_private.set_updated_at();

alter table public.outreach_templates enable row level security;

revoke all on public.outreach_templates from anon, authenticated;
grant select, insert on public.outreach_templates to authenticated;
grant update (name, subject, body, archived_at, updated_by) on public.outreach_templates to authenticated;

create policy "members read" on public.outreach_templates for select to authenticated
  using (workspace_id in (select app_private.member_workspace_ids()));
create policy "writers add" on public.outreach_templates for insert to authenticated
  with check (
    workspace_id in (select app_private.writer_workspace_ids())
    and created_by = (select auth.uid())
    and updated_by = (select auth.uid())
  );
create policy "writers change" on public.outreach_templates for update to authenticated
  using (workspace_id in (select app_private.writer_workspace_ids()))
  with check (
    workspace_id in (select app_private.writer_workspace_ids())
    and updated_by = (select auth.uid())
  );

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261227010000', 'h4a_outreach_templates');

commit;

select 'Outreach templates database update applied' as result;
