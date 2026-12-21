-- Housing4All: deal alert texts, opt-in per person (ADR-059), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- two tables (settings + log), one trigger, six functions. Removes no rows. The word "delete"
-- appears only in "on delete cascade / set null" foreign-key rules on the new tables.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261226010000') then raise exception 'Deal alert texts update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261225010000') then raise exception 'Apply the receptionist transfer update (20261225010000) first'; end if; end $$;

-- =============================================================================
-- Deal alerts by text message, opt-in per person (H3, ADR-059). Additive only.
--
--   h4a_alert_text_prefs   one row per person per workspace: on/off (off by default),
--                          their own mobile number, quiet hours (9 PM–8 AM Pacific).
--                          Only that person can read or change their row. consent_at is
--                          stamped by the database when they switch it on.
--   h4a_alert_texts        log of every alert text: sent / failed / skipped (and why).
--                          The person reads their own; admins read the workspace's.
--   h4a_alert_text_targets(ws, alert_ids) / h4a_inbound_alert_text_targets(token, alert_ids)
--        who to text about alerts created in the last 15 minutes: people who switched
--        it on, are still members, and haven't had 20 alert texts in the last day; plus
--        the workspace's texting sender. Nothing here sends a text.
--   h4a_alert_text_log(...) / h4a_inbound_alert_text_log(...)   write the log.
--
-- Sending also needs H4A_ALERT_TEXTS=on, Twilio, and a sender in Settings → Texting.
-- =============================================================================

create table public.h4a_alert_text_prefs (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  enabled boolean not null default false,
  phone text check (phone is null or phone ~ '^\+1[2-9][0-9]{9}$'),
  quiet_hours boolean not null default true,
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  check (not enabled or phone is not null)
);
comment on table public.h4a_alert_text_prefs is
  'Per-person opt-in for deal alert texts. Only the person edits their own row.';
create index h4a_alert_text_prefs_user_idx on public.h4a_alert_text_prefs (user_id);
create trigger h4a_alert_text_prefs_updated_at before update on public.h4a_alert_text_prefs
  for each row execute function app_private.set_updated_at();

-- Consent is recorded by the database, never sent by the browser.
create or replace function app_private.h4a_alert_text_consent()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.enabled and (tg_op = 'INSERT' or not old.enabled or new.phone is distinct from old.phone) then
    new.consent_at := now();
  elsif tg_op = 'UPDATE' then
    new.consent_at := old.consent_at;
  else
    new.consent_at := null;
  end if;
  return new;
end;
$$;
revoke all on function app_private.h4a_alert_text_consent() from public, anon, authenticated;
create trigger h4a_alert_text_prefs_consent before insert or update on public.h4a_alert_text_prefs
  for each row execute function app_private.h4a_alert_text_consent();

create table public.h4a_alert_texts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null,
  to_number text not null check (to_number ~ '^\+1[2-9][0-9]{9}$'),
  alert_count integer not null check (alert_count between 1 and 1000),
  status text not null check (status in ('sent', 'failed', 'skipped')),
  detail text check (detail is null or char_length(detail) <= 500),
  provider_sid text check (provider_sid is null or char_length(provider_sid) <= 64),
  created_at timestamptz not null default now()
);
comment on table public.h4a_alert_texts is 'Deal alert texts: what was sent, to whom, and why one was skipped.';
create index h4a_alert_texts_ws_idx on public.h4a_alert_texts (workspace_id, created_at desc);
create index h4a_alert_texts_user_idx on public.h4a_alert_texts (user_id, created_at desc);

alter table public.h4a_alert_text_prefs enable row level security;
alter table public.h4a_alert_texts enable row level security;
revoke all on public.h4a_alert_text_prefs, public.h4a_alert_texts from anon, authenticated;
grant select on public.h4a_alert_text_prefs to authenticated;
grant insert (workspace_id, user_id, enabled, phone, quiet_hours) on public.h4a_alert_text_prefs to authenticated;
grant update (workspace_id, user_id, enabled, phone, quiet_hours) on public.h4a_alert_text_prefs to authenticated;
grant select on public.h4a_alert_texts to authenticated;

create policy "own row: read" on public.h4a_alert_text_prefs for select to authenticated
  using (user_id = (select auth.uid()) and workspace_id in (select app_private.member_workspace_ids()));
create policy "own row: add" on public.h4a_alert_text_prefs for insert to authenticated
  with check (user_id = (select auth.uid()) and workspace_id in (select app_private.member_workspace_ids()));
create policy "own row: change" on public.h4a_alert_text_prefs for update to authenticated
  using (user_id = (select auth.uid()) and workspace_id in (select app_private.member_workspace_ids()))
  with check (user_id = (select auth.uid()) and workspace_id in (select app_private.member_workspace_ids()));

create policy "own texts, or admins" on public.h4a_alert_texts for select to authenticated
  using (
    workspace_id in (select app_private.member_workspace_ids())
    and (user_id = (select auth.uid()) or workspace_id in (select app_private.admin_workspace_ids()))
  );

-- ---------------------------------------------------------------------------
-- Who to text (internal), and the log (internal).
-- ---------------------------------------------------------------------------
create or replace function app_private.h4a_alert_text_targets(p_ws uuid, p_alert_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.sms_settings;
  v_fresh int;
begin
  select count(*) into v_fresh from public.h4a_alerts a
   where a.workspace_id = p_ws and a.id = any (coalesce(p_alert_ids, '{}'))
     and a.created_at > now() - interval '15 minutes';
  if v_fresh = 0 then
    return jsonb_build_object('status', 'none', 'recipients', '[]'::jsonb);
  end if;
  select * into s from public.sms_settings where workspace_id = p_ws;
  if s.workspace_id is null or (s.from_number is null and s.messaging_service_sid is null) then
    return jsonb_build_object('status', 'no_sender', 'recipients', '[]'::jsonb);
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'alert_count', v_fresh,
    'from', s.from_number,
    'service', s.messaging_service_sid,
    'recipients', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'phone', p.phone, 'quiet_hours', p.quiet_hours)
                       order by p.created_at)
      from public.h4a_alert_text_prefs p
      join public.workspace_members m on m.workspace_id = p.workspace_id and m.user_id = p.user_id
      where p.workspace_id = p_ws and p.enabled and p.phone is not null
        and (select count(*) from public.h4a_alert_texts t
              where t.workspace_id = p_ws and t.user_id = p.user_id and t.status = 'sent'
                and t.created_at > now() - interval '1 day') < 20
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function app_private.h4a_alert_text_log(
  p_ws uuid, p_user_id uuid, p_alert_count int, p_status text, p_detail text, p_sid text
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_phone text;
begin
  if p_status not in ('sent', 'failed', 'skipped') or coalesce(p_alert_count, 0) not between 1 and 1000 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  -- Only someone who opted in here can be logged, at the number they gave.
  select p.phone into v_phone from public.h4a_alert_text_prefs p
   where p.workspace_id = p_ws and p.user_id = p_user_id and p.enabled;
  if v_phone is null then
    raise exception 'That person isn''t getting alert texts' using errcode = 'PT404';
  end if;
  insert into public.h4a_alert_texts (workspace_id, user_id, to_number, alert_count, status, detail, provider_sid)
  values (p_ws, p_user_id, v_phone, p_alert_count, p_status, left(p_detail, 500), left(p_sid, 64));
end;
$$;
revoke all on function app_private.h4a_alert_text_targets(uuid, uuid[]) from public, anon, authenticated;
revoke all on function app_private.h4a_alert_text_log(uuid, uuid, int, text, text, text) from public, anon, authenticated;

-- Signed-in path (paste, manual entry, CSV): any member who can add listings.
create or replace function public.h4a_alert_text_targets(p_workspace_id uuid, p_alert_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app_private.h4a_require_writer(p_workspace_id);
  return app_private.h4a_alert_text_targets(p_workspace_id, p_alert_ids);
end;
$$;
create or replace function public.h4a_alert_text_log(
  p_workspace_id uuid, p_user_id uuid, p_alert_count int, p_status text, p_detail text default null, p_sid text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app_private.h4a_require_writer(p_workspace_id);
  perform app_private.h4a_alert_text_log(p_workspace_id, p_user_id, p_alert_count, p_status, p_detail, p_sid);
end;
$$;
revoke all on function public.h4a_alert_text_targets(uuid, uuid[]) from public, anon;
revoke all on function public.h4a_alert_text_log(uuid, uuid, int, text, text, text) from public, anon;
grant execute on function public.h4a_alert_text_targets(uuid, uuid[]) to authenticated;
grant execute on function public.h4a_alert_text_log(uuid, uuid, int, text, text, text) to authenticated;

-- Forwarded-email path (no session): the forwarding-address token.
create or replace function public.h4a_inbound_alert_text_targets(p_token text, p_alert_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  return app_private.h4a_alert_text_targets(app_private.h4a_require_token(p_token), p_alert_ids);
end;
$$;
create or replace function public.h4a_inbound_alert_text_log(
  p_token text, p_user_id uuid, p_alert_count int, p_status text, p_detail text default null, p_sid text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform app_private.h4a_alert_text_log(app_private.h4a_require_token(p_token), p_user_id, p_alert_count, p_status, p_detail, p_sid);
end;
$$;
revoke all on function public.h4a_inbound_alert_text_targets(text, uuid[]) from public;
revoke all on function public.h4a_inbound_alert_text_log(text, uuid, int, text, text, text) from public;
grant execute on function public.h4a_inbound_alert_text_targets(text, uuid[]) to anon, authenticated;
grant execute on function public.h4a_inbound_alert_text_log(text, uuid, int, text, text, text) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261226010000', 'h4a_deal_text_alerts');

commit;

select 'Deal alert texts database update applied' as result;
