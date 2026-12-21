-- Housing4All + AZH: web forms that replace the GoHighLevel forms (ADR-065), for Supabase
-- project jcrjzmflepnvvvneahvs. All-or-nothing (one transaction); the migration is included word
-- for word. Additive only: two new tables with their own access rules and two public functions.
-- Removes no rows. The word "delete" appears only in "on delete cascade / set null" foreign-key
-- rules on the new tables. Both forms start switched OFF.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261228010000') then raise exception 'Web forms update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261226010000') then raise exception 'Apply the deal alert texts update (20261226010000) first'; end if; end $$;

-- =============================================================================
-- Web forms that replace the GoHighLevel forms (ADR-065).
--
--   web_form_settings     per workspace: on/off (off by default), intro text,
--                         and the job list for the AZH job application.
--   web_form_submissions  every submission, readable by members; writers mark
--                         it reviewed or archived. Nobody inserts directly.
--
--   Public page /f/<slug> (no login) ── server action ──▶ web_form_submit()
--   SECURITY DEFINER: checks the form is on, validates, rate-limits, then
--     Housing4All (real_estate): seller lead form → matches or creates the
--       contact (role seller, tag web-seller-form) + a callback task.
--     AZH (construction): job application → a review task (no CRM contact).
--   Nothing is sent to the person who filled in the form (no automatic replies).
-- =============================================================================

create table public.web_form_settings (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  enabled boolean not null default false,
  intro text check (intro is null or char_length(intro) <= 1000),
  -- Job application only: the roles applicants pick from.
  positions text[] not null default array['Framer', 'Drywall', 'Painter', 'Carpenter', 'Concrete', 'Laborer', 'Project manager', 'Office'],
  updated_by uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint web_form_settings_positions check (
    cardinality(positions) between 1 and 30
    and array_position(positions, null) is null
    and pg_column_size(positions) <= 4096
  )
);
comment on table public.web_form_settings is 'Public web form (seller lead form or job application) per workspace; off by default.';
create index web_form_settings_updated_by_idx on public.web_form_settings (updated_by);
create trigger web_form_settings_updated_at before update on public.web_form_settings
  for each row execute function app_private.set_updated_at();

create table public.web_form_submissions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  form text not null check (form in ('seller', 'job_application')),
  name text not null check (char_length(name) between 1 and 120),
  phone text not null check (char_length(phone) between 7 and 40),
  email text check (email is null or char_length(email) <= 254),
  message text check (message is null or char_length(message) <= 2000),
  -- Seller lead form
  property_address text check (property_address is null or char_length(property_address) <= 300),
  units integer check (units is null or units between 1 and 10000),
  timeline text check (timeline is null or timeline in ('asap', '3_months', '6_months', '12_months', 'exploring')),
  -- Job application
  position text check (position is null or char_length(position) <= 60),
  experience_years smallint check (experience_years is null or experience_years between 0 and 60),
  sms_consent boolean not null default false,
  sms_consent_text text check (sms_consent_text is null or char_length(sms_consent_text) <= 2000),
  page_url text check (page_url is null or char_length(page_url) <= 500),
  client_key text check (client_key is null or client_key ~ '^[0-9a-f]{16,64}$'),
  contact_id uuid,
  task_id uuid,
  status text not null default 'new' check (status in ('new', 'reviewed', 'archived')),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (workspace_id, contact_id) references public.contacts (workspace_id, id) on delete set null (contact_id),
  constraint web_form_submissions_consent check (not sms_consent or sms_consent_text is not null),
  constraint web_form_submissions_shape check (
    (form = 'seller' and property_address is not null and position is null)
    or (form = 'job_application' and position is not null and property_address is null and not sms_consent)
  )
);
comment on table public.web_form_submissions is 'Public web form submissions (seller leads, job applications). Written only by web_form_submit().';
comment on column public.web_form_submissions.client_key is 'SHA-256 of the submitter IP (salted per day) for rate limiting; never the raw IP.';
create index web_form_submissions_ws_idx on public.web_form_submissions (workspace_id, status, created_at desc);
create index web_form_submissions_client_idx on public.web_form_submissions (client_key, created_at desc);
create index web_form_submissions_contact_idx on public.web_form_submissions (workspace_id, contact_id);
create index web_form_submissions_task_idx on public.web_form_submissions (task_id);
create index web_form_submissions_reviewed_by_idx on public.web_form_submissions (reviewed_by);

create or replace function app_private.web_form_submissions_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    new.reviewed_by := case when new.status = 'new' then null else auth.uid() end;
    new.reviewed_at := case when new.status = 'new' then null else now() end;
  else
    new.reviewed_by := old.reviewed_by;
    new.reviewed_at := old.reviewed_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger web_form_submissions_before_update before update on public.web_form_submissions
  for each row execute function app_private.web_form_submissions_before_update();

-- ---------------------------------------------------------------------------
-- RLS: members read; admins configure the form; writers mark submissions.
-- ---------------------------------------------------------------------------
alter table public.web_form_settings enable row level security;
alter table public.web_form_submissions enable row level security;
revoke all on public.web_form_settings, public.web_form_submissions from anon, authenticated;
grant select, insert on public.web_form_settings to authenticated;
grant update (enabled, intro, positions, updated_by) on public.web_form_settings to authenticated;
grant select on public.web_form_submissions to authenticated;
grant update (status) on public.web_form_submissions to authenticated;

create policy "members read" on public.web_form_settings for select to authenticated
  using (workspace_id in (select app_private.member_workspace_ids()));
create policy "admins insert" on public.web_form_settings for insert to authenticated
  with check (workspace_id in (select app_private.admin_workspace_ids()) and updated_by = (select auth.uid()));
create policy "admins update" on public.web_form_settings for update to authenticated
  using (workspace_id in (select app_private.admin_workspace_ids()))
  with check (workspace_id in (select app_private.admin_workspace_ids()) and updated_by = (select auth.uid()));

create policy "members read" on public.web_form_submissions for select to authenticated
  using (workspace_id in (select app_private.member_workspace_ids()));
create policy "writers update" on public.web_form_submissions for update to authenticated
  using (workspace_id in (select app_private.writer_workspace_ids()))
  with check (workspace_id in (select app_private.writer_workspace_ids()));

-- ---------------------------------------------------------------------------
-- Public: what the page needs to render (only while the form is on). The texting
-- opt-in reuses the privacy and SMS-terms links saved in the booking settings; the
-- page shows the opt-in only when both are set.
-- ---------------------------------------------------------------------------
create or replace function public.web_form_public(p_slug text)
returns table (
  workspace_id uuid, name text, brand jsonb, form text, intro text, positions text[],
  privacy_url text, sms_terms_url text
)
language sql
stable
security definer
set search_path = ''
as $$
  select w.id, w.name, w.brand,
         case w.business_type when 'real_estate' then 'seller' else 'job_application' end,
         s.intro, s.positions, b.privacy_url, b.sms_terms_url
  from public.workspaces w
  join public.web_form_settings s on s.workspace_id = w.id
  left join public.booking_settings b on b.workspace_id = w.id
  where w.slug = p_slug and s.enabled;
$$;
revoke all on function public.web_form_public(text) from public;
grant execute on function public.web_form_public(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public: submit. Validates, rate-limits, writes the submission, then the
-- contact (seller only) and a task. Returns the submission id.
-- ---------------------------------------------------------------------------
create or replace function public.web_form_submit(
  p_slug text,
  p_name text,
  p_phone text,
  p_email text,
  p_message text,
  p_property_address text,
  p_units integer,
  p_timeline text,
  p_position text,
  p_experience_years integer,
  p_sms_consent boolean,
  p_sms_consent_text text,
  p_page_url text,
  p_client_key text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  ws uuid;
  btype public.business_type;
  settings public.web_form_settings;
  kind text;
  clean_name text := btrim(coalesce(p_name, ''));
  clean_email text := nullif(btrim(coalesce(p_email, '')), '');
  clean_message text := nullif(btrim(coalesce(p_message, '')), '');
  clean_address text := nullif(btrim(coalesce(p_property_address, '')), '');
  clean_position text := nullif(btrim(coalesce(p_position, '')), '');
  phone_key text;
  email_key text;
  first_name text;
  last_name text;
  contact uuid;
  task uuid;
  sub uuid;
  consent boolean := coalesce(p_sms_consent, false);
  consent_source text;
  timeline_label text;
begin
  select w.id, w.business_type into ws, btype
  from public.workspaces w
  join public.web_form_settings s on s.workspace_id = w.id
  where w.slug = p_slug and s.enabled;
  if ws is null then
    raise exception 'This form is not available' using errcode = 'PT404';
  end if;
  select * into settings from public.web_form_settings where workspace_id = ws;
  kind := case btype when 'real_estate' then 'seller' else 'job_application' end;

  -- Rate limits: per client, per workspace, then per phone (below).
  if p_client_key is not null and p_client_key !~ '^[0-9a-f]{16,64}$' then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  if p_client_key is not null and (
    select count(*) from public.web_form_submissions
    where client_key = p_client_key and created_at > now() - interval '1 hour'
  ) >= 5 then
    raise exception 'Too many submissions. Please try again later or call us.' using errcode = 'PT429';
  end if;
  if (
    select count(*) from public.web_form_submissions
    where workspace_id = ws and created_at > now() - interval '10 minutes'
  ) >= 60 then
    raise exception 'Too many submissions. Please try again later or call us.' using errcode = 'PT429';
  end if;

  -- Validation (the server action validates too; this is the authority).
  if char_length(clean_name) not between 1 and 120 then
    raise exception 'Enter your name' using errcode = '22023';
  end if;
  phone_key := app_private.normalize_phone(p_phone);
  if phone_key is null or phone_key !~ '^\+1[2-9][0-9]{9}$' or char_length(p_phone) > 40 then
    raise exception 'Enter a valid US phone number' using errcode = '22023';
  end if;
  if clean_email is not null then
    email_key := app_private.normalize_email(clean_email);
    if email_key is null or char_length(clean_email) > 254 then
      raise exception 'Enter a valid email address' using errcode = '22023';
    end if;
  end if;
  if clean_message is not null and char_length(clean_message) > 2000 then
    raise exception 'Keep the message under 2,000 characters' using errcode = '22023';
  end if;
  if (
    select count(*) from public.web_form_submissions
    where workspace_id = ws and created_at > now() - interval '1 hour'
      and app_private.normalize_phone(phone) = phone_key
  ) >= 3 then
    raise exception 'We already received this. We will call you soon.' using errcode = 'PT429';
  end if;

  if kind = 'seller' then
    if clean_address is null or char_length(clean_address) not between 3 and 300 then
      raise exception 'Enter the property address' using errcode = '22023';
    end if;
    if p_units is not null and p_units not between 1 and 10000 then
      raise exception 'Enter the number of units' using errcode = '22023';
    end if;
    if p_timeline is not null and p_timeline not in ('asap', '3_months', '6_months', '12_months', 'exploring') then
      raise exception 'Choose a timeline' using errcode = '22023';
    end if;
    if consent and char_length(btrim(coalesce(p_sms_consent_text, ''))) not between 20 and 2000 then
      raise exception 'Invalid request' using errcode = '22023';
    end if;
  else
    if clean_position is null or not (clean_position = any (settings.positions)) then
      raise exception 'Choose a position from the list' using errcode = '22023';
    end if;
    if p_experience_years is not null and p_experience_years not between 0 and 60 then
      raise exception 'Enter years of experience (0–60)' using errcode = '22023';
    end if;
    consent := false;
  end if;

  first_name := split_part(clean_name, ' ', 1);
  last_name := nullif(btrim(substring(clean_name from char_length(first_name) + 1)), '');

  if kind = 'seller' then
    consent_source := 'Seller web form (/f/' || p_slug || ')';
    timeline_label := case p_timeline
      when 'asap' then 'As soon as possible' when '3_months' then 'Within 3 months'
      when '6_months' then 'Within 6 months' when '12_months' then 'Within 12 months'
      when 'exploring' then 'Just exploring' else 'Not given' end;

    select c.id into contact
    from public.contacts c
    where c.workspace_id = ws and c.deleted_at is null
      and (c.phone_keys @> array[phone_key] or (email_key is not null and c.email_keys @> array[email_key]))
    order by (c.phone_keys @> array[phone_key]) desc, c.created_at
    limit 1;

    if contact is null then
      insert into public.contacts (
        workspace_id, first_name, last_name, roles, emails, phones, source, tags,
        sms_consent, sms_consent_at, sms_consent_source, created_by
      )
      values (
        ws, left(first_name, 100), left(last_name, 100), array['seller'],
        case when clean_email is null then '[]'::jsonb
             else jsonb_build_array(jsonb_build_object('value', clean_email, 'label', 'personal', 'is_primary', true)) end,
        jsonb_build_array(jsonb_build_object('value', p_phone, 'label', 'mobile', 'type', 'unknown', 'is_primary', true)),
        'Seller web form', array['web-seller-form'],
        case when consent then 'express'::public.sms_consent else 'none'::public.sms_consent end,
        case when consent then now() end,
        case when consent then consent_source end,
        null
      )
      returning id into contact;
    else
      update public.contacts c
      set roles = case when 'seller' = any (c.roles) then c.roles else c.roles || array['seller'] end,
          tags = case when 'web-seller-form' = any (c.tags) then c.tags else c.tags || array['web-seller-form'] end,
          phones = case when c.phone_keys @> array[phone_key] then c.phones
                        else c.phones || jsonb_build_array(jsonb_build_object('value', p_phone, 'label', 'mobile', 'type', 'unknown', 'is_primary', false)) end,
          emails = case when email_key is null or c.email_keys @> array[email_key] then c.emails
                        else c.emails || jsonb_build_array(jsonb_build_object('value', clean_email, 'label', 'personal', 'is_primary', false)) end,
          -- Consent only ever upgrades from none; an existing level is kept as is.
          sms_consent = case when consent and c.sms_consent = 'none' then 'express'::public.sms_consent else c.sms_consent end,
          sms_consent_at = case when consent and c.sms_consent = 'none' then now() else c.sms_consent_at end,
          sms_consent_source = case when consent and c.sms_consent = 'none' then consent_source else c.sms_consent_source end
      where c.id = contact;
    end if;

    insert into public.tasks (workspace_id, title, notes, due_at, assigned_to, related_type, related_id, created_by)
    values (
      ws,
      left('Call seller lead: ' || clean_name || ' — ' || clean_address, 300),
      left('Property: ' || clean_address
        || E'\nUnits: ' || coalesce(p_units::text, 'not given')
        || E'\nTimeline: ' || timeline_label
        || E'\nSMS consent: ' || case when consent then 'yes' else 'no — call or email only' end
        || coalesce(E'\n\n' || clean_message, ''), 4000),
      now() + interval '1 day', null, 'contact', contact, null
    )
    returning id into task;

    insert into public.activities (workspace_id, type, subject_type, subject_id, body, metadata, created_by)
    values (
      ws, 'system', 'contact', contact,
      left('Submitted the seller web form for ' || clean_address, 500),
      jsonb_build_object('event', 'web_form_seller', 'units', p_units, 'timeline', p_timeline, 'sms_consent', consent),
      null
    );
  else
    insert into public.tasks (workspace_id, title, notes, due_at, assigned_to, related_type, related_id, created_by)
    values (
      ws,
      left('Review job application: ' || clean_name || ' (' || clean_position || ')', 300),
      left('Position: ' || clean_position
        || E'\nExperience: ' || coalesce(p_experience_years::text || ' years', 'not given')
        || E'\nPhone: ' || p_phone
        || coalesce(E'\nEmail: ' || clean_email, '')
        || coalesce(E'\n\n' || clean_message, ''), 4000),
      now() + interval '2 days', null, null, null, null
    )
    returning id into task;
  end if;

  insert into public.web_form_submissions (
    workspace_id, form, name, phone, email, message, property_address, units, timeline,
    position, experience_years, sms_consent, sms_consent_text, page_url, client_key, contact_id, task_id
  )
  values (
    ws, kind, clean_name, btrim(p_phone), clean_email, clean_message,
    case when kind = 'seller' then clean_address end,
    case when kind = 'seller' then p_units end,
    case when kind = 'seller' then p_timeline end,
    case when kind = 'job_application' then clean_position end,
    case when kind = 'job_application' then p_experience_years end,
    consent, case when consent then btrim(p_sms_consent_text) end,
    left(nullif(btrim(coalesce(p_page_url, '')), ''), 500), p_client_key, contact, task
  )
  returning id into sub;
  return sub;
end;
$$;
revoke all on function public.web_form_submit(text, text, text, text, text, text, integer, text, text, integer, boolean, text, text, text) from public;
grant execute on function public.web_form_submit(text, text, text, text, text, text, integer, text, text, integer, boolean, text, text, text) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261228010000', 'h4a_web_forms');

commit;

select 'Web forms database update applied' as result;
