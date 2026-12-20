-- Booking page: optional SMS opt-in (ADR-050), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- new nullable/defaulted columns, two check constraints, one new function and one new overload.
-- Removes no rows.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261220010000') then raise exception 'Booking SMS opt-in update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261218010000') then raise exception 'Apply the receptionist contact-name update (20261218010000) first'; end if; end $$;

-- =============================================================================
-- Booking page: optional text-message opt-in (ADR-050). Additive only.
--
--   booking_settings.privacy_url, .sms_terms_url   the business's own published policies.
--                                                   The opt-in box is shown only when
--                                                   BOTH are set (a texting campaign
--                                                   reviewer checks these links).
--   bookings.sms_consent, .sms_consent_text        per-booking TCPA evidence: the box was
--                                                   ticked, and the exact sentence shown.
--   public.booking_public_sms_optin(slug)          anon: the two links, only while the
--                                                   page is on and both are set.
--   public.booking_public_book(..., p_language,    new 10-argument overload. Books through
--     p_sms_consent, p_sms_consent_text)           the 8-argument function (same checks,
--                                                   limits and locking), then records the
--                                                   consent on the booking and, if the
--                                                   contact had none, on the contact
--                                                   ('express', now, "Booking page (/b/…)").
--
-- Consent only ever upgrades from 'none'. It never lifts a STOP: STOP lives in
-- outreach_suppressions, which every send checks, and only a START text removes it.
-- The 7- and 8-argument functions are unchanged. Nothing here sends a message.
-- =============================================================================

alter table public.booking_settings
  add column privacy_url text
    check (privacy_url is null or (privacy_url ~ '^https://[^[:space:]]+$' and char_length(privacy_url) <= 500)),
  add column sms_terms_url text
    check (sms_terms_url is null or (sms_terms_url ~ '^https://[^[:space:]]+$' and char_length(sms_terms_url) <= 500));
comment on column public.booking_settings.privacy_url is
  'The business''s published privacy policy (https). With sms_terms_url, turns on the booking page''s text opt-in.';
comment on column public.booking_settings.sms_terms_url is
  'The business''s published SMS terms (https). With privacy_url, turns on the booking page''s text opt-in.';
grant update (privacy_url, sms_terms_url) on public.booking_settings to authenticated;

alter table public.bookings
  add column sms_consent boolean not null default false,
  add column sms_consent_text text,
  -- Evidence: a ticked box always carries the sentence shown; an unticked one carries none.
  add constraint bookings_sms_consent_evidence check (
    (not sms_consent and sms_consent_text is null)
    or (sms_consent and sms_consent_text is not null and char_length(sms_consent_text) between 20 and 1000)
  ),
  -- Only the public booking page records consent; staff can't enter it for someone.
  add constraint bookings_sms_consent_public_only check (not sms_consent or source = 'booking_page');
comment on column public.bookings.sms_consent is 'The booker ticked the text-message opt-in on the booking page.';
comment on column public.bookings.sms_consent_text is 'The opt-in sentence exactly as shown to the booker (TCPA evidence).';

-- ---------------------------------------------------------------------------
-- Public: the policy links for the opt-in (nothing while off or incomplete).
-- ---------------------------------------------------------------------------
create or replace function public.booking_public_sms_optin(p_slug text)
returns table (privacy_url text, sms_terms_url text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.privacy_url, s.sms_terms_url
  from public.booking_settings s
  where s.workspace_id = app_private.booking_workspace(p_slug)
    and s.privacy_url is not null and s.sms_terms_url is not null;
$$;
revoke all on function public.booking_public_sms_optin(text) from public;
grant execute on function public.booking_public_sms_optin(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Public: book, with the opt-in.
-- ---------------------------------------------------------------------------
create or replace function public.booking_public_book(
  p_slug text,
  p_starts_at timestamptz,
  p_name text,
  p_email text,
  p_phone text,
  p_note text,
  p_client_key text,
  p_language text,
  p_sms_consent boolean,
  p_sms_consent_text text
)
returns table (booking_id uuid, starts_at timestamptz, ends_at timestamptz)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  ws uuid := app_private.booking_workspace(p_slug);
  r record;
  v_text text := nullif(btrim(coalesce(p_sms_consent_text, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_contact uuid;
begin
  if p_sms_consent is null then
    raise exception 'Invalid request' using errcode = '22023';
  end if;
  if p_sms_consent then
    if v_phone is null then
      raise exception 'Add a phone number to get text messages' using errcode = '22023';
    end if;
    if v_text is null or char_length(v_text) not between 20 and 1000 then
      raise exception 'Invalid request' using errcode = '22023';
    end if;
    -- The box only exists while both policy links are set; refuse consent without them.
    -- (A page that is off falls through to the booking function's own "not open" error.)
    if ws is not null and not exists (
      select 1 from public.booking_settings s
      where s.workspace_id = ws and s.privacy_url is not null and s.sms_terms_url is not null
    ) then
      raise exception 'Invalid request' using errcode = '22023';
    end if;
  end if;

  select x.booking_id, x.starts_at, x.ends_at into r
  from public.booking_public_book(p_slug, p_starts_at, p_name, p_email, p_phone, p_note, p_client_key, p_language) x
  limit 1;

  if p_sms_consent then
    update public.bookings b
       set sms_consent = true, sms_consent_text = v_text
     where b.id = r.booking_id
    returning b.contact_id into v_contact;

    -- Upgrade only from none; an existing level and its evidence are kept as they are.
    update public.contacts c
       set sms_consent = 'express',
           sms_consent_at = now(),
           sms_consent_source = 'Booking page (/b/' || lower(btrim(p_slug)) || ')'
     where c.id = v_contact and c.sms_consent = 'none';

    insert into public.activities (workspace_id, type, subject_type, subject_id, body, occurred_at, metadata, created_by)
    values (ws, 'note', 'contact', v_contact,
            'Agreed to text messages on the booking page',
            now(),
            jsonb_build_object('event', 'sms_consent', 'source', 'booking_page', 'booking_id', r.booking_id,
                               'phone', v_phone, 'language', p_language),
            null);
  end if;

  return query select r.booking_id, r.starts_at, r.ends_at;
end;
$$;

revoke all on function public.booking_public_book(text, timestamptz, text, text, text, text, text, text, boolean, text) from public;
grant execute on function public.booking_public_book(text, timestamptz, text, text, text, text, text, text, boolean, text) to anon, authenticated;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261220010000', 'h4a_booking_sms_optin');

commit;

select 'Booking SMS opt-in database update applied' as result;
