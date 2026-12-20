-- Receptionist: one AI agent per business (ADR-052), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- one new nullable column with a check, and receptionist_config() also returns it.
-- Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261221010000') then raise exception 'Receptionist AI agent update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261220010000') then raise exception 'Apply the booking SMS opt-in update (20261220010000) first'; end if; end $$;

-- =============================================================================
-- Receptionist: each business can have its own AI agent (ADR-052). Additive only.
--
--   receptionist_settings.ai_sip_uri   the SIP address of THIS workspace's AI agent
--                                       (ElevenLabs). Null = the app-wide
--                                       RECEPTIONIST_AI_SIP_URI is used, as before.
--   public.receptionist_config(token)  also returns ai_sip_uri (same token check).
--
-- Lets AZH Builders run its own receptionist line next to Housing4All's: its own
-- Twilio number, its own agent and script, calls filed in its own workspace.
-- =============================================================================

alter table public.receptionist_settings
  add column ai_sip_uri text
    check (ai_sip_uri is null or (ai_sip_uri ~* '^sips?:[^[:space:]<>"]+$' and char_length(ai_sip_uri) <= 300));
comment on column public.receptionist_settings.ai_sip_uri is
  'SIP address of this workspace''s AI agent. Null = the app-wide RECEPTIONIST_AI_SIP_URI.';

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
  ('20261221010000', 'azh_receptionist_ai_agent');

commit;

select 'Receptionist AI agent database update applied' as result;
