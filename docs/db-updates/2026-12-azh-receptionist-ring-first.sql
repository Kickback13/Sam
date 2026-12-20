-- Receptionist: forwarded lines go straight to the AI (ADR-055), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- one new column that defaults to the current behaviour (true), and receptionist_config()
-- also returns it. Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261222010000') then raise exception 'Receptionist ring-first update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261221010000') then raise exception 'Apply the receptionist AI agent update (20261221010000) first'; end if; end $$;

-- =============================================================================
-- Receptionist: calls forwarded by the phone company go straight to the AI (ADR-055).
-- Additive only.
--
--   receptionist_settings.ring_first   true (default, as before): during business hours
--                                       the app rings the default route first. false:
--                                       every call goes straight to the AI, because the
--                                       phone company (Ooma ring group, T-Mobile
--                                       conditional forward) already rang people before
--                                       forwarding the call here.
--   public.receptionist_config(token)  also returns ring_first (same token check).
-- =============================================================================

alter table public.receptionist_settings
  add column ring_first boolean not null default true;
comment on column public.receptionist_settings.ring_first is
  'Ring the default route before the AI. Off for lines the phone company forwards after ringing people.';

create or replace function public.receptionist_config(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  s public.receptionist_settings;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  select * into s from public.receptionist_settings where workspace_id = ws;
  return jsonb_build_object(
    'workspace_name', (select w.name from public.workspaces w where w.id = ws),
    'enabled', coalesce(s.enabled, false),
    'ring_seconds', coalesce(s.ring_seconds, 15),
    'time_zone', coalesce(s.time_zone, 'America/Los_Angeles'),
    'hours', coalesce(s.hours, '{}'::jsonb),
    'greeting_en', s.greeting_en,
    'greeting_es', s.greeting_es,
    'ai_sip_uri', s.ai_sip_uri,
    'ring_first', coalesce(s.ring_first, true),
    'routes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', r.id, 'name', r.name, 'forward_to', r.forward_to, 'keywords', to_jsonb(r.keywords),
               'languages', to_jsonb(r.languages), 'is_default', r.is_default)
             order by r.position, r.created_at)
      from public.receptionist_routes r where r.workspace_id = ws and r.active), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.receptionist_config(text) from public;
grant execute on function public.receptionist_config(text) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261222010000', 'azh_receptionist_ring_first');

commit;

select 'Receptionist ring-first database update applied' as result;
