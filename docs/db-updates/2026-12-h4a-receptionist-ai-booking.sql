-- Receptionist: the AI books calls on the booking page (ADR-057), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- one new column (off by default) and two functions. Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261224010000') then raise exception 'Receptionist AI booking update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261223010000') then raise exception 'Apply the receptionist morning summary update (20261223010000) first'; end if; end $$;

-- =============================================================================
-- Receptionist: the AI books calls on the booking page during a call (ADR-057).
-- Additive only.
--
--   receptionist_settings.ai_booking   off by default. On = the AI agent may offer
--                                       open times and book one while on the phone.
--   public.receptionist_ai_slots(token, from_day)   open times from the business's
--        own booking page (same hours, notice, length and conflicts as /b/<slug>).
--   public.receptionist_ai_book(token, starts_at, name, phone, email, note, language, call_ref)
--        books through public.booking_public_book (same checks, limits, locking,
--        contact match, activity and task), with a note that the AI booked it.
--
-- Both run as anon with the receptionist token (like the call webhooks) and return
-- nothing useful unless the AI switch AND the booking page are on. Google Calendar
-- sync comes later; nothing here sends a message.
-- =============================================================================

alter table public.receptionist_settings
  add column ai_booking boolean not null default false;
comment on column public.receptionist_settings.ai_booking is
  'Let the AI receptionist book calls on this business''s booking page during a call.';

create or replace function public.receptionist_ai_slots(p_token text, p_from date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  bs public.booking_settings;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  if not coalesce((select s.ai_booking from public.receptionist_settings s where s.workspace_id = ws), false) then
    return jsonb_build_object('status', 'off');
  end if;
  select * into bs from public.booking_settings s where s.workspace_id = ws;
  if bs.workspace_id is null or not bs.enabled
     or app_private.booking_workspace((select w.slug from public.workspaces w where w.id = ws)) is null then
    return jsonb_build_object('status', 'closed');
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'time_zone', bs.time_zone,
    'meeting_minutes', bs.meeting_minutes,
    'title', bs.title,
    'location', bs.location,
    'slots', coalesce((
      select jsonb_agg(o.starts_at order by o.starts_at)
      from (select x.starts_at from app_private.booking_open_slots(ws) x
             where (x.starts_at at time zone bs.time_zone)::date >= coalesce(p_from, (now() at time zone bs.time_zone)::date)
             order by x.starts_at
             limit 8) o), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.receptionist_ai_slots(text, date) from public;
grant execute on function public.receptionist_ai_slots(text, date) to anon, authenticated;

create or replace function public.receptionist_ai_book(
  p_token text,
  p_starts_at timestamptz,
  p_name text,
  p_phone text,
  p_email text,
  p_note text,
  p_language text,
  p_call_ref text
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  v_slug text;
  bs public.booking_settings;
  r record;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  if not coalesce((select s.ai_booking from public.receptionist_settings s where s.workspace_id = ws), false) then
    raise exception 'The AI receptionist can''t book calls for this business' using errcode = 'PT404';
  end if;
  if p_call_ref is not null and char_length(p_call_ref) > 200 then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  select w.slug into v_slug from public.workspaces w where w.id = ws;

  select x.booking_id, x.starts_at, x.ends_at into r
  from public.booking_public_book(
    v_slug, p_starts_at, p_name, p_email, p_phone,
    left('Booked by the AI receptionist during a phone call.' || coalesce(E'\n' || nullif(btrim(p_note), ''), ''), 2000),
    -- One key per call (or caller), so the booking page's per-client limit applies to the AI too.
    encode(extensions.digest('receptionist:' || ws::text || ':' || coalesce(nullif(btrim(p_call_ref), ''), btrim(coalesce(p_phone, ''))), 'sha256'), 'hex'),
    coalesce(p_language, 'en')) x
  limit 1;

  select * into bs from public.booking_settings s where s.workspace_id = ws;
  insert into public.audit_log (workspace_id, actor_id, action, entity_type, entity_id, diff)
  values (ws, null, 'receptionist.ai_booked', 'booking', r.booking_id,
          jsonb_build_object('starts_at', r.starts_at));
  return jsonb_build_object('booking_id', r.booking_id, 'starts_at', r.starts_at, 'ends_at', r.ends_at,
                            'time_zone', bs.time_zone, 'meeting_minutes', bs.meeting_minutes,
                            'location', bs.location);
end;
$$;
revoke all on function public.receptionist_ai_book(text, timestamptz, text, text, text, text, text, text) from public;
grant execute on function public.receptionist_ai_book(text, timestamptz, text, text, text, text, text, text) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261224010000', 'h4a_receptionist_ai_booking');

commit;

select 'Receptionist AI booking database update applied' as result;
