-- Receptionist: instant team text for a hot call (ADR-082) for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only.
-- Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20270102010000') or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'receptionist_settings' and column_name = 'hot_alerts') then raise exception 'Receptionist hot alerts already applied'; end if; end $$;

-- =============================================================================
-- Receptionist: instant team text for a hot call (ADR-082). Additive only.
--
--   receptionist_settings.hot_alerts    off by default. On = right after the AI's report,
--                                       a call that sounds urgent, or a seller lead,
--                                       texts the team at once.
--   receptionist_calls.hot_alert_at / hot_alert_status   one alert per call, and how it went.
--   public.receptionist_hot_alert_claim(token, call_id, reason)
--        Claims the call's alert once and returns the team's numbers. The numbers are the
--        morning summary's text recipients (the team's own phones, set by an owner or
--        admin), never the caller. At most 10 alerts an hour per business.
--   public.receptionist_hot_alert_finish(token, call_id, delivered, error)
--        Records how the texts went, and the audit log.
--
-- Both run as anon with the receptionist token, like the call webhooks. Texts go only to
-- the team, never to a caller.
-- =============================================================================

alter table public.receptionist_settings
  add column hot_alerts boolean not null default false;
comment on column public.receptionist_settings.hot_alerts is
  'Text the team at once when a call sounds urgent or is a seller lead (to the morning summary''s numbers).';

alter table public.receptionist_calls
  add column hot_alert_at timestamptz,
  add column hot_alert_status text
    check (hot_alert_status is null or hot_alert_status in ('sending', 'sent', 'failed'));

create or replace function public.receptionist_hot_alert_claim(p_token text, p_call_id uuid, p_reason text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  c public.receptionist_calls;
  v_recipients text[];
  sms public.sms_settings;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  if p_reason is null or p_reason not in ('urgent', 'seller', 'urgent_seller') then
    raise exception 'Unknown reason' using errcode = '22023';
  end if;
  if not coalesce((select s.hot_alerts from public.receptionist_settings s where s.workspace_id = ws), false) then
    return jsonb_build_object('status', 'off');
  end if;
  select * into c from public.receptionist_calls k where k.workspace_id = ws and k.id = p_call_id for update;
  if not found then
    return jsonb_build_object('status', 'off');
  end if;
  if c.hot_alert_at is not null then
    return jsonb_build_object('status', 'done');
  end if;
  select d.sms_recipients into v_recipients from public.receptionist_digest_settings d where d.workspace_id = ws;
  if coalesce(cardinality(v_recipients), 0) = 0 then
    return jsonb_build_object('status', 'no_recipients');
  end if;
  if (select count(*) from public.receptionist_calls k
       where k.workspace_id = ws and k.hot_alert_at > now() - interval '1 hour') >= 10 then
    return jsonb_build_object('status', 'limited');
  end if;

  update public.receptionist_calls set hot_alert_at = now(), hot_alert_status = 'sending'
   where workspace_id = ws and id = c.id;
  select * into sms from public.sms_settings where workspace_id = ws;
  return jsonb_build_object(
    'status', 'ready',
    'workspace_name', (select w.name from public.workspaces w where w.id = ws),
    'workspace_slug', (select w.slug from public.workspaces w where w.id = ws),
    'recipients', to_jsonb(v_recipients),
    'sms_from', sms.from_number,
    'sms_service', sms.messaging_service_sid,
    'caller_name', coalesce(c.caller_name, (select ct.full_name from public.contacts ct
                                             where ct.workspace_id = ws and ct.id = c.contact_id)),
    'from_number', c.from_number,
    'summary', left(c.summary, 300),
    'route_name', c.route_name,
    'deal_id', c.deal_id
  );
end;
$$;
comment on function public.receptionist_hot_alert_claim(text, uuid, text) is
  'Webhooks (token): claim one call''s hot-call alert and return the team''s numbers (once per call, 10 an hour).';
revoke all on function public.receptionist_hot_alert_claim(text, uuid, text) from public;
grant execute on function public.receptionist_hot_alert_claim(text, uuid, text) to anon, authenticated;

create or replace function public.receptionist_hot_alert_finish(p_token text, p_call_id uuid, p_delivered integer, p_error text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  v_status text := case when coalesce(p_delivered, 0) > 0 then 'sent' else 'failed' end;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  update public.receptionist_calls set hot_alert_status = v_status
   where workspace_id = ws and id = p_call_id and hot_alert_status = 'sending';
  if not found then
    return;
  end if;
  insert into public.audit_log (workspace_id, actor_id, action, entity_type, entity_id, diff)
  values (ws, null, 'receptionist.hot_alert_' || v_status, 'receptionist_call', p_call_id,
          jsonb_strip_nulls(jsonb_build_object('delivered', greatest(coalesce(p_delivered, 0), 0),
                                               'error', left(p_error, 300))));
end;
$$;
comment on function public.receptionist_hot_alert_finish(text, uuid, integer, text) is
  'Webhooks (token): record how a call''s hot-call alert texts went.';
revoke all on function public.receptionist_hot_alert_finish(text, uuid, integer, text) from public;
grant execute on function public.receptionist_hot_alert_finish(text, uuid, integer, text) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20270102010000', 'h4a_receptionist_hot_alerts');

commit;

select 'Receptionist hot alerts database update applied' as result;
