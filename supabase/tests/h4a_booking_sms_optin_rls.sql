-- =============================================================================
-- Housing4All Track RLS suite: booking page text-message opt-in (ADR-050).
--
-- Throwaway users/workspaces in a subtransaction that is ALWAYS rolled back,
-- impersonation through `anon` and `authenticated`.
-- Safe on hosted after the migration:
--   node scripts/rls-hosted-sql.mjs supabase/tests/h4a_booking_sms_optin_rls.sql
--
-- Covers: the opt-in links are public only while the page is on and BOTH are set;
-- links must be https; an admin can set them; consent is refused without the links,
-- without a phone, without the sentence, or when null; a ticked box stores the
-- sentence on the booking, makes a new contact 'express' with source and time, and
-- logs an activity; an existing consent level is kept; an unticked box records
-- nothing; a STOP stays in force; staff can't enter or change consent; the 8-argument
-- function still works; anon reads no table.
--
-- Run locally: psql "$DB_URL" -f supabase/tests/h4a_booking_sms_optin_rls.sql   (or pnpm test:rls)
-- =============================================================================

create or replace function pg_temp.h4a_booking_sms_optin_rls_suite()
returns table (test_no bigint, test_name text, ok boolean, info text)
language plpgsql
as $sb$
declare
  results jsonb := '[]'::jsonb;
  admin_a uuid := 'aaaaaaaa-0000-4000-a000-0000000009c0';
  ws_a uuid := 'aaaaaaaa-1111-4000-a000-0000000009c1';
  slug_a text := 'h4a-smsopt-rls-test-a';
  consent text := 'Yes, SMSOPT RLS A may send me text messages at the phone number above. Reply STOP to opt out.';
  slots timestamptz[];
  b uuid;
  n bigint;
  t text;
  t2 text;
  ts timestamptz;
begin
  begin -- fixture subtransaction (always rolled back)

    insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
    values (admin_a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
            'h4a-smsopt-rls-admin@rls.test', '', now(), '{}', '{}', now(), now());
    insert into public.workspaces (id, name, slug, business_type, is_demo)
    values (ws_a, 'SMSOPT RLS A', slug_a, 'real_estate', true);
    insert into public.workspace_members (workspace_id, user_id, role) values (ws_a, admin_a, 'admin');
    insert into public.booking_settings (workspace_id, enabled, host_user_id, min_notice_hours, max_days_ahead, hours,
                                         privacy_url, sms_terms_url)
    values (ws_a, false, admin_a, 0, 14,
            '{"sun":[["00:00","23:30"]],"mon":[["00:00","23:30"]],"tue":[["00:00","23:30"]],"wed":[["00:00","23:30"]],"thu":[["00:00","23:30"]],"fri":[["00:00","23:30"]],"sat":[["00:00","23:30"]]}',
            'https://example.test/privacy', 'https://example.test/terms#sms');
    -- A contact who already gave written consent elsewhere.
    insert into public.contacts (workspace_id, first_name, phones, sms_consent, sms_consent_at, sms_consent_source, created_by)
    values (ws_a, 'Written', '[{"value": "(619) 555-0144", "is_primary": true}]', 'written',
            '2026-01-02T00:00:00Z', 'Signed listing agreement', admin_a);
    -- A number that texted STOP before.
    insert into public.outreach_suppressions (workspace_id, channel, value, reason, note, created_by)
    values (ws_a, 'sms', '+16195550155', 'stop', 'Texted STOP', admin_a);

    -- 1. Nothing public while the page is off, even with both links set.
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    select count(*) into n from public.booking_public_sms_optin(slug_a);
    results := results || jsonb_build_object('test', 'no opt-in links while the page is off', 'passed', n = 0, 'detail', n);

    perform set_config('role', 'postgres', true);
    update public.booking_settings set enabled = true where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    select x.privacy_url || ' ' || x.sms_terms_url into t from public.booking_public_sms_optin(slug_a) x;
    results := results || jsonb_build_object('test', 'the page shows both links once it is on', 'passed',
      t = 'https://example.test/privacy https://example.test/terms#sms', 'detail', t);
    select array_agg(s.starts_at order by s.starts_at) into slots
    from (select x.starts_at from public.booking_public_slots(slug_a) x order by x.starts_at limit 10) s;
    results := results || jsonb_build_object('test', 'the page has open slots', 'passed', coalesce(array_length(slots, 1), 0) >= 8, 'detail', array_length(slots, 1));

    -- 2. Half-set links: no box, and consent is refused.
    perform set_config('role', 'postgres', true);
    update public.booking_settings set sms_terms_url = null where workspace_id = ws_a;
    perform set_config('role', 'anon', true);
    select count(*) into n from public.booking_public_sms_optin(slug_a);
    results := results || jsonb_build_object('test', 'one link alone shows no box', 'passed', n = 0, 'detail', n);
    begin
      perform * from public.booking_public_book(slug_a, slots[1], 'No Links', 'nolinks@rls.test', '(619) 555-0111', null, null, 'en', true, consent);
      results := results || jsonb_build_object('test', 'consent is refused without both links', 'passed', false, 'detail', 'booked');
    exception when others then
      results := results || jsonb_build_object('test', 'consent is refused without both links', 'passed', sqlstate = '22023', 'detail', sqlstate);
    end;

    -- 3. Links must be https (database check).
    perform set_config('role', 'postgres', true);
    begin
      update public.booking_settings set sms_terms_url = 'http://example.test/terms' where workspace_id = ws_a;
      results := results || jsonb_build_object('test', 'a non-https link is refused', 'passed', false, 'detail', 'saved');
    exception when others then
      results := results || jsonb_build_object('test', 'a non-https link is refused', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;

    -- 4. An admin sets the link through RLS.
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    update public.booking_settings set sms_terms_url = 'https://example.test/terms#sms' where workspace_id = ws_a;
    select s.sms_terms_url into t from public.booking_settings s where s.workspace_id = ws_a;
    results := results || jsonb_build_object('test', 'an admin can set the SMS terms link', 'passed', t = 'https://example.test/terms#sms', 'detail', t);

    -- 5. Bad consent input.
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    begin
      perform * from public.booking_public_book(slug_a, slots[1], 'No Phone', 'nophone@rls.test', null, null, null, 'en', true, consent);
      results := results || jsonb_build_object('test', 'consent without a phone is refused', 'passed', false, 'detail', 'booked');
    exception when others then
      results := results || jsonb_build_object('test', 'consent without a phone is refused', 'passed', sqlstate = '22023' and sqlerrm = 'Add a phone number to get text messages', 'detail', sqlstate || ' ' || sqlerrm);
    end;
    begin
      perform * from public.booking_public_book(slug_a, slots[1], 'Short Text', 'short@rls.test', '(619) 555-0112', null, null, 'en', true, 'yes');
      results := results || jsonb_build_object('test', 'consent without the sentence is refused', 'passed', false, 'detail', 'booked');
    exception when others then
      results := results || jsonb_build_object('test', 'consent without the sentence is refused', 'passed', sqlstate = '22023', 'detail', sqlstate);
    end;
    begin
      perform * from public.booking_public_book(slug_a, slots[1], 'Null Consent', 'null@rls.test', '(619) 555-0113', null, null, 'en', null, null);
      results := results || jsonb_build_object('test', 'a null consent flag is refused', 'passed', false, 'detail', 'booked');
    exception when others then
      results := results || jsonb_build_object('test', 'a null consent flag is refused', 'passed', sqlstate = '22023', 'detail', sqlstate);
    end;

    -- 6. A ticked box on a new contact.
    select x.booking_id into b from public.booking_public_book(slug_a, slots[1], 'Tia Texter', 'tia@rls.test', '(619) 555-0121', null, null, 'es', true, consent) x;
    perform set_config('role', 'postgres', true);
    select k.sms_consent::text || '|' || coalesce(k.sms_consent_text, '') into t from public.bookings k where k.id = b;
    results := results || jsonb_build_object('test', 'the booking stores the consent and its exact sentence', 'passed', t = 'true|' || consent, 'detail', t);
    select c.sms_consent::text, c.sms_consent_source, c.sms_consent_at into t, t2, ts
    from public.contacts c join public.bookings k on k.contact_id = c.id where k.id = b;
    results := results || jsonb_build_object('test', 'a new contact gets express consent with source and time', 'passed',
      t = 'express' and t2 = 'Booking page (/b/' || slug_a || ')' and ts is not null, 'detail', t || ' / ' || t2);
    select count(*) into n from public.activities a join public.bookings k on k.contact_id = a.subject_id
    where k.id = b and a.type = 'note' and a.metadata ->> 'event' = 'sms_consent' and a.metadata ->> 'booking_id' = b::text;
    results := results || jsonb_build_object('test', 'consent is logged on the contact''s timeline', 'passed', n = 1, 'detail', n);
    select c.language into t from public.contacts c join public.bookings k on k.contact_id = c.id where k.id = b;
    results := results || jsonb_build_object('test', 'the Spanish language still applies with consent', 'passed', t = 'es', 'detail', t);

    -- 7. An existing consent level is kept.
    perform set_config('role', 'anon', true);
    select x.booking_id into b from public.booking_public_book(slug_a, slots[2], 'Written Again', null, '(619) 555-0144', null, null, 'en', true, consent) x;
    perform set_config('role', 'postgres', true);
    select c.sms_consent::text, c.sms_consent_source into t, t2
    from public.contacts c join public.bookings k on k.contact_id = c.id where k.id = b;
    results := results || jsonb_build_object('test', 'an existing written consent is kept as is', 'passed',
      t = 'written' and t2 = 'Signed listing agreement', 'detail', t || ' / ' || t2);

    -- 8. An unticked box records nothing.
    perform set_config('role', 'anon', true);
    select x.booking_id into b from public.booking_public_book(slug_a, slots[3], 'No Thanks', 'nothanks@rls.test', '(619) 555-0131', null, null, 'en', false, 'ignored when the box is not ticked') x;
    perform set_config('role', 'postgres', true);
    select k.sms_consent::text || '|' || coalesce(k.sms_consent_text, '-') || '|' || c.sms_consent::text into t
    from public.bookings k join public.contacts c on c.id = k.contact_id where k.id = b;
    results := results || jsonb_build_object('test', 'an unticked box records no consent', 'passed', t = 'false|-|none', 'detail', t);

    -- 9. A STOP stays in force.
    perform set_config('role', 'anon', true);
    perform * from public.booking_public_book(slug_a, slots[4], 'Stopped Before', 'stopped@rls.test', '(619) 555-0155', null, null, 'en', true, consent);
    perform set_config('role', 'postgres', true);
    select count(*) into n from public.outreach_suppressions x
    where x.workspace_id = ws_a and x.channel = 'sms' and x.value = '+16195550155' and x.reason = 'stop';
    results := results || jsonb_build_object('test', 'ticking the box never lifts a STOP', 'passed', n = 1, 'detail', n);

    -- 10. Staff can't enter or change consent.
    perform set_config('role', 'authenticated', true);
    perform set_config('request.jwt.claims', json_build_object('sub', admin_a, 'role', 'authenticated')::text, true);
    begin
      insert into public.bookings (workspace_id, kind, starts_at, ends_at, name, source, created_by, sms_consent, sms_consent_text)
      values (ws_a, 'meeting', slots[5], slots[5] + interval '30 minutes', 'Staff Entry', 'staff', admin_a, true, consent);
      results := results || jsonb_build_object('test', 'staff can''t record consent on a booking', 'passed', false, 'detail', 'inserted');
    exception when others then
      results := results || jsonb_build_object('test', 'staff can''t record consent on a booking', 'passed', sqlstate = '23514', 'detail', sqlstate);
    end;
    begin
      update public.bookings set sms_consent = false, sms_consent_text = null where workspace_id = ws_a;
      results := results || jsonb_build_object('test', 'staff can''t change recorded consent', 'passed', false, 'detail', 'updated');
    exception when others then
      results := results || jsonb_build_object('test', 'staff can''t change recorded consent', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    -- 11. The older paths still work; anon still reads nothing directly.
    perform set_config('role', 'anon', true);
    perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
    select x.booking_id into b from public.booking_public_book(slug_a, slots[6], 'Eight Args', 'eight@rls.test', null, null, null, 'en') x;
    results := results || jsonb_build_object('test', 'the 8-argument booking still works', 'passed', b is not null, 'detail', b);
    begin
      select count(*) into n from public.booking_settings;
      results := results || jsonb_build_object('test', 'anon reads no booking settings', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon reads no booking settings', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;
    begin
      select count(*) into n from public.bookings;
      results := results || jsonb_build_object('test', 'anon reads no bookings', 'passed', false, 'detail', n);
    exception when others then
      results := results || jsonb_build_object('test', 'anon reads no bookings', 'passed', sqlstate = '42501', 'detail', sqlstate);
    end;

    raise exception using errcode = 'RLSOK', message = 'rolling back booking opt-in RLS fixtures';
  exception
    when sqlstate 'RLSOK' then
      null;
  end;

  return query
  select x.ord, x.val ->> 'test', (x.val ->> 'passed')::boolean, x.val ->> 'detail'
  from jsonb_array_elements(results) with ordinality as x(val, ord)
  order by x.ord;
end;
$sb$;

select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed,
  coalesce(string_agg(test_name || ': ' || info, E'\n') filter (where not ok), '') as failures,
  (select count(*) from public.workspaces where slug like 'h4a-smsopt-rls-test-%') as leftover_workspaces,
  (select count(*) from auth.users where email like 'h4a-smsopt-rls-%@rls.test') as leftover_users,
  jsonb_agg(jsonb_build_object('n', test_no, 'test', test_name, 'passed', ok, 'detail', info) order by test_no) as results
from pg_temp.h4a_booking_sms_optin_rls_suite();
