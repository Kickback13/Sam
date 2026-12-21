-- Housing4All: listing record checks (ADR-072), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word.
-- Lets a RentCast request log row belong to a Deal Finder listing instead of a property, so
-- listing checks count against the monthly limit. Changes no rows; no deletes.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261231010000') then raise exception 'Listing record check update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261230010000') then raise exception 'Apply the database hardening update (20261230010000) first'; end if; end $$;

-- =============================================================================
-- Housing4All (ADR-072): check a Deal Finder listing against its property record.
--
-- RentCast requests are logged in property_data_pulls, which is also how the
-- monthly cost limit is counted. Until now every pull belonged to a property.
-- A listing that hasn't been promoted to a property yet had nowhere to log a
-- request, so a check on it could not be counted. This lets a pull belong to a
-- listing instead (exactly one of property_id / listing_id), so listing checks
-- count against the same monthly limit.
--
-- Additive: no rows change. property_id becomes nullable, guarded by a check.
-- =============================================================================

-- h4a_listings already has unique (workspace_id, id), so a pull's listing must be in the
-- pull's own workspace.
alter table public.property_data_pulls alter column property_id drop not null;
alter table public.property_data_pulls add column listing_id uuid;
alter table public.property_data_pulls
  add constraint property_data_pulls_listing_fkey
  foreign key (workspace_id, listing_id) references public.h4a_listings (workspace_id, id) on delete cascade;
alter table public.property_data_pulls
  add constraint property_data_pulls_one_subject check (num_nonnulls(property_id, listing_id) = 1);

create index property_data_pulls_listing_idx
  on public.property_data_pulls (workspace_id, listing_id, fetched_at desc)
  where listing_id is not null;

comment on column public.property_data_pulls.listing_id is
  'Set instead of property_id when the request checked a Deal Finder listing (ADR-072).';

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261231010000', 'h4a_listing_record_check');

commit;

select 'Listing record check update applied' as result;
