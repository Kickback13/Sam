-- Training section (ADR-047) for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only.
-- Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261206010000') or to_regclass('public.training_videos') is not null then raise exception 'Training section already applied'; end if; end $$;

-- =============================================================================
-- Training section (ADR-047): how-to videos inside the app, for both businesses.
--
--   training_videos   one row per video: section, title, YouTube video id (Unlisted on
--                     Sam's channel, embedded), length, audience, written steps.
--                     Members read; "admins" videos only owners/admins read.
--                     Only owners/admins add, change or remove videos.
--   training_views    "Mark as watched": one row per person per video. People mark and
--                     unmark only their own; owners/admins see everyone's (who trained).
--
-- No video files are stored here, only the YouTube id. Additive only.
-- =============================================================================

create table public.training_videos (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  section text not null check (char_length(btrim(section)) between 1 and 60),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  youtube_id text not null check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  duration_seconds integer check (duration_seconds is null or duration_seconds between 1 and 36000),
  audience text not null default 'everyone' check (audience in ('everyone', 'admins')),
  steps text not null default '' check (char_length(steps) <= 4000),
  position integer not null default 0,
  created_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index training_videos_ws_idx on public.training_videos (workspace_id, section, position);

create trigger training_videos_updated_at before update on public.training_videos
  for each row execute function app_private.set_updated_at();

alter table public.training_videos enable row level security;
revoke all on public.training_videos from anon, authenticated;
grant select, insert, update, delete on public.training_videos to authenticated;

create policy "members read training" on public.training_videos for select to authenticated
  using (
    workspace_id in (select app_private.member_workspace_ids())
    and (audience = 'everyone' or workspace_id in (select app_private.admin_workspace_ids()))
  );
create policy "admins add training" on public.training_videos for insert to authenticated
  with check (workspace_id in (select app_private.admin_workspace_ids()));
create policy "admins change training" on public.training_videos for update to authenticated
  using (workspace_id in (select app_private.admin_workspace_ids()))
  with check (workspace_id in (select app_private.admin_workspace_ids()));
create policy "admins remove training" on public.training_videos for delete to authenticated
  using (workspace_id in (select app_private.admin_workspace_ids()));

create table public.training_views (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  video_id uuid not null references public.training_videos (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  watched_at timestamptz not null default now(),
  unique (video_id, user_id)
);
create index training_views_ws_idx on public.training_views (workspace_id);
create index training_views_user_idx on public.training_views (user_id);

alter table public.training_views enable row level security;
revoke all on public.training_views from anon, authenticated;
grant select, insert, delete on public.training_views to authenticated;

create policy "own or admin read views" on public.training_views for select to authenticated
  using (
    user_id = (select auth.uid())
    or workspace_id in (select app_private.admin_workspace_ids())
  );
-- The video must be one this person can see (the subquery runs under RLS) in the same workspace.
create policy "members mark own watched" on public.training_views for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and workspace_id in (select app_private.member_workspace_ids())
    and exists (select 1 from public.training_videos v
                where v.id = video_id and v.workspace_id = training_views.workspace_id)
  );
create policy "members unmark own" on public.training_views for delete to authenticated
  using (user_id = (select auth.uid()));

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261206010000', 'h4a_training');

commit;

select 'Training section database update applied' as result;
