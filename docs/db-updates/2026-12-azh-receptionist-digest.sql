-- Receptionist morning summary (ADR-056), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- one new table (off by default, no recipients) and four functions. Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261223010000') then raise exception 'Receptionist morning summary update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261222010000') then raise exception 'Apply the receptionist ring-first update (20261222010000) first'; end if; end $$;

-- =============================================================================
-- Receptionist morning summary (ADR-056). Additive only.
--
-- Every morning (~7:30 AM Pacific) each business can get a text (and later an
-- email) listing yesterday's calls nobody on staff picked up: the AI answered,
-- the caller left a voicemail, or the call was missed.
--
--   public.receptionist_digest_settings   per business: on/off, who gets it,
--                                          what to do on a day with no calls,
--                                          the job key's SHA-256, the last run.
--   public.receptionist_digest_create_key(workspace)   owner/admin: makes the
--        key the scheduled job uses for THIS business (shown once).
--   public.receptionist_digest_claim(key, day)   the scheduled job (anon): returns
--        that business's summary for that day, once. Only that business.
--   public.receptionist_digest_finish(key, day, status, error, sent)   records the result.
--
-- No service-role key (ADR-007/022): the job presents a per-business key, like
-- the receptionist's webhook token. Off by default; no recipients by default.
-- =============================================================================

create table public.receptionist_digest_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  enabled boolean not null default false,
  -- false = skip the text on a day with no calls; true = send "no missed calls".
  send_when_empty boolean not null default false,
  sms_recipients text[] not null default '{}'
    check (cardinality(sms_recipients) <= 5
       and array_to_string(sms_recipients, ',') ~ '^(\+1[2-9][0-9]{9}(,\+1[2-9][0-9]{9})*)?$'),
  email_recipients text[] not null default '{}'
    check (cardinality(email_recipients) <= 5
       and pg_column_size(email_recipients) <= 2048
       and array_to_string(email_recipients, ',') ~* '^([^@,[:space:]]+@[^@,[:space:]]+\.[a-z]{2,}(,[^@,[:space:]]+@[^@,[:space:]]+\.[a-z]{2,})*)?$'),
  key_hash text unique check (key_hash is null or key_hash ~ '^[0-9a-f]{64}$'),
  key_created_at timestamptz,
  last_day date,
  last_status text check (last_status is null or last_status in ('sending', 'sent', 'skipped', 'failed')),
  last_error text check (last_error is null or char_length(last_error) <= 500),
  last_run_at timestamptz,
  last_call_count integer check (last_call_count is null or last_call_count >= 0),
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.receptionist_digest_settings is
  'Receptionist morning summary: on/off and recipients per business. The job key is stored only as a SHA-256.';
create index receptionist_digest_settings_updated_by_idx on public.receptionist_digest_settings (updated_by);
create trigger receptionist_digest_settings_updated_at before update on public.receptionist_digest_settings
  for each row execute function app_private.set_updated_at();

alter table public.receptionist_digest_settings enable row level security;
revoke all on public.receptionist_digest_settings from anon, authenticated;
grant select (workspace_id, enabled, send_when_empty, sms_recipients, email_recipients, key_created_at,
              last_day, last_status, last_error, last_run_at, last_call_count, updated_by, created_at, updated_at)
  on public.receptionist_digest_settings to authenticated;
grant insert (workspace_id, enabled, send_when_empty, sms_recipients, email_recipients, updated_by)
  on public.receptionist_digest_settings to authenticated;
grant update (enabled, send_when_empty, sms_recipients, email_recipients, updated_by)
  on public.receptionist_digest_settings to authenticated;

create policy "members read" on public.receptionist_digest_settings for select to authenticated
  using (workspace_id in (select app_private.member_workspace_ids()));
create policy "admins insert" on public.receptionist_digest_settings for insert to authenticated
  with check (workspace_id in (select app_private.admin_workspace_ids()));
create policy "admins update" on public.receptionist_digest_settings for update to authenticated
  using (workspace_id in (select app_private.admin_workspace_ids()))
  with check (workspace_id in (select app_private.admin_workspace_ids()));

-- ---------------------------------------------------------------------------
-- Owner/admin: make (or replace) this business's job key. Returned once.
-- ---------------------------------------------------------------------------
create or replace function public.receptionist_digest_create_key(p_workspace_id uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  k text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  if p_workspace_id not in (select app_private.admin_workspace_ids()) then
    raise exception 'Only an owner or admin can manage the morning summary' using errcode = '42501';
  end if;
  insert into public.receptionist_digest_settings (workspace_id, key_hash, key_created_at, updated_by)
  values (p_workspace_id, encode(extensions.digest(k, 'sha256'), 'hex'), now(), auth.uid())
  on conflict (workspace_id) do update
    set key_hash = excluded.key_hash, key_created_at = excluded.key_created_at, updated_by = excluded.updated_by;
  insert into public.audit_log (workspace_id, actor_id, action, entity_type, diff)
  values (p_workspace_id, auth.uid(), 'receptionist.digest_key_created', 'receptionist', '{}'::jsonb);
  return k;
end;
$$;
revoke all on function public.receptionist_digest_create_key(uuid) from public, anon;
grant execute on function public.receptionist_digest_create_key(uuid) to authenticated;

create or replace function app_private.receptionist_digest_workspace(p_key text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.workspace_id from public.receptionist_digest_settings s
   where p_key is not null and char_length(p_key) between 20 and 200
     and s.key_hash = encode(extensions.digest(p_key, 'sha256'), 'hex');
$$;
revoke all on function app_private.receptionist_digest_workspace(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- The scheduled job: claim one business's summary for one day (its own time
-- zone). Returns {"status": "off" | "done" | "ready", ...}. "ready" includes the
-- calls; a day is claimed once (a failed or stuck run can be retried).
-- ---------------------------------------------------------------------------
create or replace function public.receptionist_digest_claim(p_key text, p_day date)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_digest_workspace(p_key);
  d public.receptionist_digest_settings;
  tz text;
  sms public.sms_settings;
begin
  if ws is null then
    raise exception 'Unknown morning summary key' using errcode = '42501';
  end if;
  if p_day is null or p_day > current_date or p_day < current_date - 7 then
    raise exception 'Pick a day in the last week' using errcode = '22023';
  end if;
  select * into d from public.receptionist_digest_settings where workspace_id = ws for update;
  if not d.enabled then
    return jsonb_build_object('status', 'off');
  end if;
  if d.last_day = p_day and (d.last_status in ('sent', 'skipped')
      or (d.last_status = 'sending' and d.last_run_at > now() - interval '30 minutes')) then
    return jsonb_build_object('status', 'done');
  end if;
  update public.receptionist_digest_settings
     set last_day = p_day, last_status = 'sending', last_error = null, last_run_at = now()
   where workspace_id = ws;
  tz := coalesce((select s.time_zone from public.receptionist_settings s where s.workspace_id = ws),
                 'America/Los_Angeles');
  select * into sms from public.sms_settings where workspace_id = ws;
  return jsonb_build_object(
    'status', 'ready',
    'workspace_name', (select w.name from public.workspaces w where w.id = ws),
    'workspace_slug', (select w.slug from public.workspaces w where w.id = ws),
    'time_zone', tz,
    'send_when_empty', d.send_when_empty,
    'sms_recipients', to_jsonb(d.sms_recipients),
    'email_recipients', to_jsonb(d.email_recipients),
    'sms_from', sms.from_number,
    'sms_service', sms.messaging_service_sid,
    'calls', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'started_at', c.started_at, 'outcome', c.outcome,
               'caller_name', c.caller_name, 'from_number', c.from_number,
               'summary', left(c.summary, 600), 'language', c.language,
               'contact_id', c.contact_id, 'task_id', c.task_id,
               'urgent_text', left(coalesce(c.summary, '') || ' ' || coalesce((
                 select string_agg(t ->> 'text', ' ') from jsonb_array_elements(c.transcript) t
                  where t ->> 'role' = 'caller'), ''), 4000))
             order by c.started_at)
      from (select * from public.receptionist_calls rc
             where rc.workspace_id = ws
               and rc.outcome in ('answered_by_ai', 'voicemail', 'missed')
               and rc.started_at >= (p_day::timestamp at time zone tz)
               and rc.started_at < ((p_day + 1)::timestamp at time zone tz)
             order by rc.started_at
             limit 50) c), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.receptionist_digest_claim(text, date) from public;
grant execute on function public.receptionist_digest_claim(text, date) to anon, authenticated;

create or replace function public.receptionist_digest_finish(
  p_key text, p_day date, p_status text, p_error text, p_call_count integer)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_digest_workspace(p_key);
begin
  if ws is null then
    raise exception 'Unknown morning summary key' using errcode = '42501';
  end if;
  if p_status not in ('sent', 'skipped', 'failed') then
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  update public.receptionist_digest_settings
     set last_status = p_status, last_error = left(p_error, 500), last_run_at = now(),
         last_call_count = greatest(coalesce(p_call_count, 0), 0)
   where workspace_id = ws and last_day = p_day;
  insert into public.audit_log (workspace_id, actor_id, action, entity_type, diff)
  values (ws, null, 'receptionist.digest_' || p_status, 'receptionist',
          jsonb_build_object('day', p_day, 'calls', greatest(coalesce(p_call_count, 0), 0)));
end;
$$;
revoke all on function public.receptionist_digest_finish(text, date, text, text, integer) from public;
grant execute on function public.receptionist_digest_finish(text, date, text, text, integer) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261223010000', 'azh_receptionist_morning_digest');

commit;

select 'Receptionist morning summary database update applied' as result;
