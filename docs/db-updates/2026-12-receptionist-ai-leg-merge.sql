-- AI receptionist: one call row and one task when the AI answers (ADR-048), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only.
-- Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261217010000') or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'receptionist_calls' and column_name = 'ai_call_sid') then raise exception 'Receptionist AI-leg merge already applied'; end if; end $$;

-- =============================================================================
-- AI receptionist: one call row (and one task) when the AI answers (ADR-048).
--
-- When nobody picks up, Twilio dials the ElevenLabs agent over SIP as a CHILD call with
-- its own CallSid. ElevenLabs' post-call report carries that child SID, so it created a
-- second receptionist_calls row and a second "Call back" task. Now:
--   - receptionist_calls.ai_call_sid   the child (AI leg) SID, learned from Twilio's <Dial>
--                                      result (DialCallSid) on the after-ai step
--   - receptionist_record_call         with ai_leg=true folds the report into the parent:
--                                      by ai_call_sid, else same caller + line within 3 min;
--                                      with ai_call_sid on the parent, folds in a leg row that
--                                      arrived first (moving its details, dropping its open task)
--   - the AI leg's duration never replaces the whole call's; the open task's title and
--     notes pick up the caller's name and summary when they arrive later.
-- Additive: one nullable column, one index, the function replaced. Existing rows untouched.
-- =============================================================================

alter table public.receptionist_calls
  add column ai_call_sid text check (ai_call_sid is null or char_length(ai_call_sid) between 1 and 200);
create index receptionist_calls_ai_call_sid_idx on public.receptionist_calls (workspace_id, ai_call_sid)
  where ai_call_sid is not null;

create or replace function public.receptionist_record_call(p_token text, p_call jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  c public.receptionist_calls;
  v_provider text := p_call ->> 'provider';
  v_call_id text := left(p_call ->> 'provider_call_id', 200);
  v_from text := app_private.normalize_phone(p_call ->> 'from_number');
  v_outcome text := p_call ->> 'outcome';
  v_route uuid;
  v_route_name text;
  v_assignee uuid;
  v_contact uuid;
  v_name text;
  v_body text;
  v_existing boolean;
  -- AI leg (ADR-048): Twilio dials the AI over SIP as a CHILD call with its own CallSid.
  v_ai_leg boolean := coalesce((p_call ->> 'ai_leg')::boolean, false);
  v_ai_sid text := nullif(left(p_call ->> 'ai_call_sid', 200), '');
  v_started timestamptz := nullif(p_call ->> 'started_at', '')::timestamptz;
  v_to text := left(p_call ->> 'to_number', 40);
  child public.receptionist_calls;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  if v_provider not in ('twilio', 'elevenlabs') or coalesce(v_call_id, '') = '' then
    raise exception 'provider and provider_call_id are required' using errcode = '22023';
  end if;
  if v_outcome is not null and v_outcome not in ('in_progress', 'answered', 'answered_by_ai', 'voicemail', 'missed') then
    raise exception 'Unknown outcome %', v_outcome using errcode = '22023';
  end if;

  -- Route: by id (must belong to this workspace) or by name.
  if p_call ? 'route_id' and p_call ->> 'route_id' ~ '^[0-9a-f-]{36}$' then
    select r.id, r.name, r.assignee_user_id into v_route, v_route_name, v_assignee
      from public.receptionist_routes r where r.workspace_id = ws and r.id = (p_call ->> 'route_id')::uuid;
  end if;

  select * into c from public.receptionist_calls
   where workspace_id = ws and provider = v_provider and provider_call_id = v_call_id for update;
  v_existing := found;

  -- The AI's post-call report carries the CHILD (SIP leg) CallSid. Fold it into the
  -- parent call: first by the child SID the parent learned from Twilio's <Dial> result,
  -- else the same caller on the same line within 3 minutes (the parent row is written
  -- when the call starts, always before the AI's report).
  if not v_existing and v_ai_leg and v_provider = 'twilio' then
    select * into c from public.receptionist_calls
     where workspace_id = ws and provider = 'twilio' and ai_call_sid = v_call_id
     for update;
    v_existing := found;
    if not v_existing and v_from is not null then
      select * into c from public.receptionist_calls p
       where p.workspace_id = ws and p.provider = 'twilio' and p.provider_call_id <> v_call_id
         and p.from_number = v_from
         and (v_to is null or p.to_number is null or p.to_number = v_to)
         and (p.ai_call_sid is null or p.ai_call_sid = v_call_id)
         and jsonb_array_length(p.transcript) = 0
         and p.outcome in ('in_progress', 'answered_by_ai')
         and p.started_at between coalesce(v_started, now()) - interval '3 minutes'
                              and coalesce(v_started, now()) + interval '3 minutes'
       order by abs(extract(epoch from p.started_at - coalesce(v_started, now())))
       limit 1
       for update;
      v_existing := found;
    end if;
    if v_existing then
      update public.receptionist_calls set ai_call_sid = coalesce(ai_call_sid, v_call_id)
       where id = c.id returning * into c;
    end if;
  end if;

  if not v_existing then
    insert into public.receptionist_calls (workspace_id, provider, provider_call_id, from_number, to_number, started_at)
    values (ws, v_provider, v_call_id, coalesce(v_from, left(p_call ->> 'from_number', 40)),
            left(p_call ->> 'to_number', 40),
            coalesce(nullif(p_call ->> 'started_at', '')::timestamptz, now()))
    returning * into c;
  end if;

  -- The parent learns its AI leg's SID. If the AI's report already made a separate row
  -- for that leg (it arrived first), fold that row in and keep a single task.
  if v_ai_sid is not null and not v_ai_leg then
    update public.receptionist_calls set ai_call_sid = coalesce(ai_call_sid, v_ai_sid)
     where id = c.id returning * into c;
    select * into child from public.receptionist_calls
     where workspace_id = ws and provider = 'twilio' and provider_call_id = v_ai_sid and id <> c.id
     for update;
    if found then
      update public.receptionist_calls set
        language = coalesce(language, child.language),
        route_id = coalesce(route_id, child.route_id),
        route_name = coalesce(route_name, child.route_name),
        caller_name = coalesce(caller_name, child.caller_name),
        transcript = case when jsonb_array_length(transcript) = 0 then child.transcript else transcript end,
        summary = coalesce(summary, child.summary),
        summary_source = coalesce(summary_source, child.summary_source),
        contact_id = coalesce(contact_id, child.contact_id),
        task_id = coalesce(task_id, child.task_id)
       where id = c.id returning * into c;
      -- One task per call: drop the leg's own task unless the parent adopted it or someone worked it.
      if child.task_id is not null and child.task_id is distinct from c.task_id then
        delete from public.tasks where id = child.task_id and workspace_id = ws and status = 'open';
      end if;
      if child.activity_id is not null then
        delete from public.activities where id = child.activity_id and workspace_id = ws;
      end if;
      delete from public.receptionist_calls where id = child.id;
    end if;
  end if;

  update public.receptionist_calls set
    from_number = coalesce(from_number, v_from, left(p_call ->> 'from_number', 40)),
    to_number = coalesce(to_number, left(p_call ->> 'to_number', 40)),
    ended_at = coalesce(nullif(p_call ->> 'ended_at', '')::timestamptz, ended_at),
    duration_secs = case when v_ai_leg then coalesce(duration_secs, nullif(p_call ->> 'duration_secs', '')::integer)
                         else coalesce(nullif(p_call ->> 'duration_secs', '')::integer, duration_secs) end,
    language = coalesce(case when p_call ->> 'language' in ('en', 'es') then p_call ->> 'language' end, language),
    -- An outcome only moves forward (a late "missed" never overwrites "answered").
    outcome = case
      when v_outcome is null then outcome
      when outcome in ('answered', 'answered_by_ai') and v_outcome in ('missed', 'voicemail', 'in_progress') then outcome
      when outcome = 'voicemail' and v_outcome in ('missed', 'in_progress') then outcome
      else v_outcome end,
    route_id = coalesce(v_route, route_id),
    route_name = coalesce(v_route_name, route_name),
    caller_name = coalesce(nullif(left(btrim(p_call ->> 'caller_name'), 120), ''), caller_name),
    transcript = case when jsonb_typeof(p_call -> 'transcript') = 'array'
                       and jsonb_array_length(p_call -> 'transcript') > 0 then p_call -> 'transcript'
                      else transcript end,
    summary = coalesce(nullif(left(p_call ->> 'summary', 5000), ''), summary),
    summary_source = coalesce(nullif(left(p_call ->> 'summary_source', 80), ''), summary_source),
    voicemail_url = coalesce(case when p_call ->> 'voicemail_url' ~* '^https://' then left(p_call ->> 'voicemail_url', 2048) end, voicemail_url)
  where id = c.id
  returning * into c;

  -- Contact: match by phone, or create one so the call isn't lost.
  if c.contact_id is null and c.from_number is not null and c.from_number ~ '^\+?[0-9]{7,15}$' then
    select ct.id into v_contact from public.contacts ct
     where ct.workspace_id = ws and ct.deleted_at is null and c.from_number = any (ct.phone_keys)
     order by ct.created_at limit 1;
    if v_contact is null then
      v_name := coalesce(c.caller_name, 'Caller');
      insert into public.contacts (workspace_id, first_name, last_name, phones, tags, source, created_by)
      values (ws, left(split_part(v_name, ' ', 1), 100),
              nullif(left(btrim(substr(v_name, char_length(split_part(v_name, ' ', 1)) + 1)), 100), ''),
              jsonb_build_array(jsonb_build_object('value', c.from_number, 'label', 'phone', 'type', 'unknown', 'is_primary', true)),
              array['receptionist'], 'AI receptionist', null)
      returning id into v_contact;
    end if;
    update public.receptionist_calls set contact_id = v_contact where id = c.id returning * into c;
  end if;

  -- Timeline: one `call` activity per call, kept up to date as details arrive.
  if c.contact_id is not null then
    v_body := 'Phone call (' || case c.outcome
                when 'answered' then 'answered'
                when 'answered_by_ai' then 'answered by the AI receptionist'
                when 'voicemail' then 'voicemail'
                when 'missed' then 'missed'
                else 'in progress' end || ')'
              || coalesce(' · ' || c.route_name, '')
              || coalesce(E'\n' || c.summary, '');
    if c.activity_id is null then
      insert into public.activities (workspace_id, type, subject_type, subject_id, body, occurred_at, metadata, created_by)
      values (ws, 'call', 'contact', c.contact_id, left(v_body, 20000), c.started_at,
              jsonb_build_object('kind', 'receptionist', 'call_id', c.id, 'provider', c.provider), null)
      returning id into c.activity_id;
      update public.receptionist_calls set activity_id = c.activity_id where id = c.id;
    else
      update public.activities set body = left(v_body, 20000) where id = c.activity_id and workspace_id = ws;
    end if;
  end if;

  -- Follow-up task when nobody picked up (missed / voicemail / AI took a message).
  if c.task_id is null and c.contact_id is not null and c.outcome in ('missed', 'voicemail', 'answered_by_ai') then
    if v_assignee is null and c.route_id is not null then
      select r.assignee_user_id into v_assignee from public.receptionist_routes r where r.id = c.route_id;
    end if;
    if v_assignee is null then
      select r.assignee_user_id into v_assignee from public.receptionist_routes r
       where r.workspace_id = ws and r.is_default and r.active;
    end if;
    -- Only assign to someone who is still a member of this workspace.
    if v_assignee is not null and not exists (
      select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = v_assignee) then
      v_assignee := null;
    end if;
    insert into public.tasks (workspace_id, title, notes, due_at, assigned_to, related_type, related_id, created_by)
    values (ws,
            left('Call back ' || coalesce(c.caller_name, c.from_number, 'caller') || ' (' ||
                 case c.outcome when 'missed' then 'missed call' when 'voicemail' then 'voicemail'
                      else 'AI receptionist' end || ')', 300),
            c.summary, now() + interval '4 hours', v_assignee, 'contact', c.contact_id, null)
    returning id into c.task_id;
    update public.receptionist_calls set task_id = c.task_id where id = c.id;
  end if;

  -- Details can arrive after the task was made (Twilio reports first, the AI's summary
  -- later): keep the still-open task's title and notes current.
  if c.task_id is not null and (c.caller_name is not null or c.summary is not null) then
    update public.tasks t set
      title = left('Call back ' || coalesce(c.caller_name, c.from_number, 'caller') || ' (' ||
                   case c.outcome when 'missed' then 'missed call' when 'voicemail' then 'voicemail'
                        else 'AI receptionist' end || ')', 300),
      notes = coalesce(t.notes, c.summary)
     where t.id = c.task_id and t.workspace_id = ws and t.status = 'open';
  end if;

  return c.id;
end;
$$;
revoke all on function public.receptionist_record_call(text, jsonb) from public;
grant execute on function public.receptionist_record_call(text, jsonb) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261217010000', 'h4a_receptionist_ai_leg_merge');

commit;

select 'Receptionist AI-leg merge database update applied' as result;
