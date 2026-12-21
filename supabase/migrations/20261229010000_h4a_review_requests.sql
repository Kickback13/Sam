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
