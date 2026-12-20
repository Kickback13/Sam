-- Receptionist: the AI transfers a caller to a person (ADR-058), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- two settings columns (off by default), three call columns, two functions, one trigger. Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261225010000') then raise exception 'Receptionist transfer update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261224010000') then raise exception 'Apply the receptionist AI booking update (20261224010000) first'; end if; end $$;

-- =============================================================================
-- Receptionist: the AI hands a caller to a person mid-call (ADR-058). Additive only.
--
--   receptionist_settings.ai_transfer   off by default. On = the AI agent may transfer.
--   receptionist_settings.transfer_to   the business's transfer number (E.164).
--   receptionist_calls.transfer_*       who the call went to, when, and whether they answered.
--   public.receptionist_ai_transfer_start(token, caller, call_ref, department)
--        finds the live call the AI is on and the number to send it to: the matching
--        department's (route's) number, else the business's transfer number. Never the
--        caller or the line itself. The app then asks Twilio to connect the caller.
--   public.receptionist_transfer_update(token, call_sid, status)
--        records 'calling' / 'answered' / 'no_answer' / 'failed'. Answered closes the
--        open callback task; a person already talked to the caller.
--   trigger: a callback task made after an answered transfer is closed (done) at once.
--
-- Business hours are checked in the app (same rule as ringing people first).
-- Nothing here places a call by itself.
-- =============================================================================

alter table public.receptionist_settings
  add column ai_transfer boolean not null default false,
  add column transfer_to text check (transfer_to is null or transfer_to ~ '^\+[1-9][0-9]{7,14}$');
comment on column public.receptionist_settings.ai_transfer is
  'Let the AI receptionist transfer a caller to a person during business hours.';
comment on column public.receptionist_settings.transfer_to is
  'Where the AI transfers callers when no department number matches (E.164).';

alter table public.receptionist_calls
  add column transfer_to text check (transfer_to is null or transfer_to ~ '^\+[1-9][0-9]{7,14}$'),
  add column transfer_status text check (transfer_status is null or transfer_status in ('calling', 'answered', 'no_answer', 'failed')),
  add column transferred_at timestamptz;

create or replace function public.receptionist_ai_transfer_start(
  p_token text,
  p_caller text,
  p_call_ref text,
  p_department text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  s public.receptionist_settings;
  c public.receptionist_calls;
  v_from text := app_private.normalize_phone(p_caller);
  v_ref text := nullif(btrim(coalesce(p_call_ref, '')), '');
  v_to text;
  v_dept text;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  if v_ref is not null and char_length(v_ref) > 200 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  select * into s from public.receptionist_settings where workspace_id = ws;
  if not coalesce(s.ai_transfer, false) then
    return jsonb_build_object('status', 'off');
  end if;

  -- The live call: the AI leg's own SID if the parent already knows it, else the newest
  -- unfinished call from this caller in the last hour.
  if v_ref is not null then
    select * into c from public.receptionist_calls
     where workspace_id = ws and provider = 'twilio' and ai_call_sid = v_ref
       and ended_at is null and outcome in ('in_progress', 'answered_by_ai')
     for update;
  end if;
  if c.id is null and v_from is not null then
    select * into c from public.receptionist_calls p
     where p.workspace_id = ws and p.provider = 'twilio' and p.from_number = v_from
       and p.ended_at is null and p.outcome in ('in_progress', 'answered_by_ai')
       and (v_ref is null or p.ai_call_sid is null or p.ai_call_sid = v_ref)
       and p.started_at > now() - interval '1 hour'
     order by p.started_at desc
     limit 1
     for update;
  end if;
  if c.id is null then
    return jsonb_build_object('status', 'no_call');
  end if;
  if c.transfer_status in ('calling', 'answered') then
    return jsonb_build_object('status', 'already');
  end if;

  -- A department (route) by name, if the caller asked for one and it has a number.
  if nullif(btrim(coalesce(p_department, '')), '') is not null then
    select r.forward_to, r.name into v_to, v_dept from public.receptionist_routes r
     where r.workspace_id = ws and r.active and r.forward_to is not null
       and lower(r.name) = lower(btrim(p_department))
     limit 1;
  end if;
  v_to := coalesce(v_to, s.transfer_to);
  if v_to is null then
    return jsonb_build_object('status', 'no_number');
  end if;
  -- Never back to the caller or to the line they called (that would loop).
  if right(regexp_replace(v_to, '\D', '', 'g'), 10) in (
       right(regexp_replace(coalesce(c.from_number, ''), '\D', '', 'g'), 10),
       right(regexp_replace(coalesce(c.to_number, ''), '\D', '', 'g'), 10)) then
    return jsonb_build_object('status', 'no_number');
  end if;

  -- Remember the AI leg so its post-call report lands on this call (ADR-048).
  if v_ref is not null and c.ai_call_sid is null then
    update public.receptionist_calls set ai_call_sid = v_ref where id = c.id;
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'call_sid', c.provider_call_id,
    'to', v_to,
    'line', c.to_number,
    'department', v_dept,
    'time_zone', coalesce(s.time_zone, 'America/Los_Angeles'),
    'hours', coalesce(s.hours, '{}'::jsonb)
  );
end;
$$;
revoke all on function public.receptionist_ai_transfer_start(text, text, text, text) from public;
grant execute on function public.receptionist_ai_transfer_start(text, text, text, text) to anon, authenticated;

create or replace function public.receptionist_transfer_update(
  p_token text,
  p_call_sid text,
  p_status text,
  p_to text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  c public.receptionist_calls;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  if p_status not in ('calling', 'answered', 'no_answer', 'failed')
     or coalesce(p_call_sid, '') = '' or char_length(p_call_sid) > 200
     or (p_to is not null and p_to !~ '^\+[1-9][0-9]{7,14}$') then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  select * into c from public.receptionist_calls
   where workspace_id = ws and provider = 'twilio' and provider_call_id = p_call_sid
   for update;
  if c.id is null then
    raise exception 'Unknown call' using errcode = 'PT404';
  end if;
  -- Only forward: calling → answered / no_answer / failed. A result never goes back.
  if p_status = 'calling' and c.transfer_status is not null then
    raise exception 'Already transferring' using errcode = 'PT409';
  end if;
  if p_status <> 'calling' and c.transfer_status is distinct from 'calling' then
    return;
  end if;
  update public.receptionist_calls set
    transfer_status = p_status,
    transfer_to = coalesce(p_to, transfer_to),
    transferred_at = coalesce(transferred_at, now())
   where id = c.id;
  insert into public.audit_log (workspace_id, actor_id, action, entity_type, entity_id, diff)
  values (ws, null, 'receptionist.transfer_' || p_status, 'receptionist_call', c.id,
          jsonb_build_object('to', coalesce(p_to, c.transfer_to)));
end;
$$;
revoke all on function public.receptionist_transfer_update(text, text, text, text) from public;
grant execute on function public.receptionist_transfer_update(text, text, text, text) to anon, authenticated;

-- A callback task made after a person answered a transfer is closed right away: the
-- caller already talked to someone. (The AI's report can arrive before or after.)
create or replace function app_private.receptionist_close_task_after_transfer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.transfer_status = 'answered' and new.task_id is not null then
    update public.tasks set status = 'done'
     where id = new.task_id and workspace_id = new.workspace_id and status = 'open';
  end if;
  return new;
end;
$$;
revoke all on function app_private.receptionist_close_task_after_transfer() from public, anon, authenticated;
create trigger receptionist_calls_close_task_after_transfer
  after update of task_id, transfer_status on public.receptionist_calls
  for each row when (new.transfer_status = 'answered' and new.task_id is not null)
  execute function app_private.receptionist_close_task_after_transfer();

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261225010000', 'azh_receptionist_transfer');

commit;

select 'Receptionist transfer database update applied' as result;
