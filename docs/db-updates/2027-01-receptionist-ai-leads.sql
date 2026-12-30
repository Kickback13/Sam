-- Receptionist: a seller's call becomes a New Deal (ADR-081) for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only.
-- Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20270101010000') or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'receptionist_settings' and column_name = 'ai_leads') then raise exception 'Receptionist AI leads already applied'; end if; end $$;

-- =============================================================================
-- Receptionist: a seller's call becomes a New Deal in the pipeline (ADR-081).
-- Additive only.
--
--   receptionist_settings.ai_leads   off by default. On = when the AI agent learns that
--                                    the caller wants to sell a property, and the
--                                    property's address, the call becomes a deal.
--   receptionist_calls.deal_id       the deal a call created or joined.
--   public.receptionist_call_lead(token, call_id, lead)
--        After the post-call report is filed. Real estate businesses only. Reuses the
--        property when the address is already on file and joins its open deal instead of
--        making a second one. The property's address and units are labeled as told to
--        the AI by the caller (properties.field_sources), never as verified.
--
-- Runs as anon with the receptionist token, like the call webhooks. Nothing here sends a
-- message.
-- =============================================================================

alter table public.receptionist_settings
  add column ai_leads boolean not null default false;
comment on column public.receptionist_settings.ai_leads is
  'Turn a seller''s call into a New Deal in the pipeline (real estate businesses).';

alter table public.receptionist_calls
  add column deal_id uuid,
  add constraint receptionist_calls_deal_fk foreign key (workspace_id, deal_id)
    references public.deals (workspace_id, id) on delete set null (deal_id);
create index receptionist_calls_deal_idx on public.receptionist_calls (workspace_id, deal_id);

create or replace function public.receptionist_call_lead(p_token text, p_call_id uuid, p_lead jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.receptionist_token_workspace(p_token);
  c public.receptionist_calls;
  v_kind text := lower(btrim(coalesce(p_lead ->> 'caller_type', '')));
  v_address text := left(btrim(regexp_replace(coalesce(p_lead ->> 'address', ''), '\s+', ' ', 'g')), 300);
  v_city text := nullif(left(btrim(coalesce(p_lead ->> 'city', '')), 80), '');
  v_zip text := substring(coalesce(p_lead ->> 'zip', '') from '\d{5}');
  v_units integer;
  v_pipeline uuid;
  v_stage uuid;
  v_property uuid;
  v_deal uuid;
  v_assignee uuid;
  v_source jsonb;
  v_new_deal boolean := false;
begin
  if ws is null then
    raise exception 'Unknown receptionist token' using errcode = '42501';
  end if;
  if not coalesce((select s.ai_leads from public.receptionist_settings s where s.workspace_id = ws), false) then
    return null;
  end if;
  if (select w.business_type from public.workspaces w where w.id = ws) <> 'real_estate' then
    return null;
  end if;
  if v_kind <> 'seller' or char_length(v_address) < 5 or v_address !~ '\d' then
    return null;
  end if;
  if coalesce(p_lead ->> 'units', '') ~ '^\d{1,6}$' then
    v_units := (p_lead ->> 'units')::integer;
    if v_units not between 1 and 100000 then v_units := null; end if;
  end if;

  select * into c from public.receptionist_calls k where k.workspace_id = ws and k.id = p_call_id for update;
  if not found then
    return null;
  end if;
  if c.deal_id is not null then
    return c.deal_id;
  end if;

  select p.id into v_pipeline from public.pipelines p
   where p.workspace_id = ws and p.kind = 'acquisition'
   order by p.is_default desc, p.position, p.created_at
   limit 1;
  select s.id into v_stage from public.pipeline_stages s
   where s.workspace_id = ws and s.pipeline_id = v_pipeline and not s.is_won and not s.is_lost
   order by s.position, s.created_at
   limit 1;
  if v_stage is null then
    return null;
  end if;

  -- Accuracy is the product: what the caller told the AI, labeled as such.
  v_source := jsonb_build_object('source', 'receptionist', 'label', 'Told to the AI receptionist by the caller',
                                 'url', null, 'fetched_at', now(), 'user_id', null);

  select p.id into v_property from public.properties p
   where p.workspace_id = ws and p.deleted_at is null and lower(p.address) = lower(v_address)
     and (v_zip is null or p.zip is null or p.zip = v_zip)
   order by p.created_at
   limit 1;
  if v_property is null then
    insert into public.properties (workspace_id, address, city, zip, units, owner_contact_id,
                                   field_sources, tags, created_by)
    values (ws, v_address, v_city, v_zip, v_units, c.contact_id,
            jsonb_strip_nulls(jsonb_build_object(
              'address', v_source,
              'units', case when v_units is not null then v_source end)),
            array['receptionist'], null)
    returning id into v_property;
  end if;

  select d.id into v_deal from public.deals d
   where d.workspace_id = ws and d.property_id = v_property and d.deleted_at is null and d.status = 'open'
   order by d.created_at
   limit 1;
  if v_deal is null then
    select t.assigned_to into v_assignee from public.tasks t where t.workspace_id = ws and t.id = c.task_id;
    insert into public.deals (workspace_id, pipeline_id, stage_id, title, property_id, primary_contact_id,
                              units, source, assigned_to, notes, created_by)
    values (ws, v_pipeline, v_stage, left('Seller call: ' || v_address, 200), v_property, c.contact_id,
            v_units, 'AI receptionist', v_assignee,
            nullif(left(coalesce(c.summary, ''), 5000), ''), null)
    returning id into v_deal;
    v_new_deal := true;
  end if;

  if c.contact_id is not null then
    insert into public.deal_contacts (workspace_id, deal_id, contact_id, role)
    values (ws, v_deal, c.contact_id, 'Seller')
    on conflict (deal_id, contact_id) do nothing;
  end if;

  update public.receptionist_calls set deal_id = v_deal where workspace_id = ws and id = c.id;

  insert into public.audit_log (workspace_id, actor_id, action, entity_type, entity_id, diff)
  values (ws, null, case when v_new_deal then 'receptionist.ai_lead_created' else 'receptionist.ai_lead_joined' end,
          'deal', v_deal, jsonb_build_object('call_id', c.id, 'property_id', v_property));
  return v_deal;
end;
$$;
comment on function public.receptionist_call_lead(text, uuid, jsonb) is
  'Webhooks (token): turn a seller''s call into a New Deal, or join the open deal on that property.';
revoke all on function public.receptionist_call_lead(text, uuid, jsonb) from public;
grant execute on function public.receptionist_call_lead(text, uuid, jsonb) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20270101010000', 'h4a_receptionist_ai_leads');

commit;

select 'Receptionist AI leads database update applied' as result;
