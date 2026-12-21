-- Housing4All + AZH: Google review requests (ADR-066), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word. Additive only:
-- one new optional column (the Google review link) on the existing outreach settings table.
-- Removes no rows and changes no existing values.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261229010000') then raise exception 'Review requests update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261228010000') then raise exception 'Apply the web forms update (20261228010000) first'; end if; end $$;

-- =============================================================================
-- Housing4All + AZH (ADR-066): Google review requests.
--
-- One optional setting per workspace: the business's Google review link (the
-- "Ask for reviews" link from its Google Business Profile). The contact page
-- turns it into a ready-to-send message that a person copies or opens in their
-- own email or texts. The app sends nothing.
--
-- Additive only: one nullable column on outreach_settings. The table's existing
-- rules apply (members read; owners and admins change it).
-- =============================================================================

alter table public.outreach_settings
  add column google_review_url text
    check (
      google_review_url is null
      or (char_length(google_review_url) <= 500 and google_review_url ~ '^https://[^[:space:]]+$')
    );

comment on column public.outreach_settings.google_review_url is
  'Google review link for this business (https). Shown in the contact page''s review request card; nothing is sent by the app.';

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261229010000', 'h4a_review_requests');

commit;

select 'Review requests database update applied' as result;
