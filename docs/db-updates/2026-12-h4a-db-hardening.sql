-- Housing4All: database hardening (ADR-068), for Supabase project jcrjzmflepnvvvneahvs.
-- All-or-nothing (one transaction); the migration is included word for word.
-- Removes signed-out access from seven functions meant for signed-in people, and adds
-- two indexes. Changes no rows, no tables and no data.

begin;

do $$ begin if exists (select 1 from supabase_migrations.schema_migrations where version = '20261230010000') then raise exception 'Database hardening update already applied'; end if; if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261229010000') then raise exception 'Apply the review requests update (20261229010000) first'; end if; end $$;

-- =============================================================================
-- Housing4All (ADR-068): database hardening from the Supabase advisor.
--
-- 1. Seven SECURITY DEFINER functions were meant for signed-in people only. Their
--    migrations revoked EXECUTE from PUBLIC and granted it to authenticated, but
--    Supabase's default privileges also grant EXECUTE to anon on every new
--    function in public, so signed-out callers could reach them. Each one already
--    refuses a caller without a session (auth.uid() or an admin check), so nothing
--    was exposed; this removes the anon grant so the database says so too.
-- 2. Two foreign keys without a covering index (advisor: unindexed_foreign_keys).
--
-- Additive only: no data changes, no table changes.
-- =============================================================================

revoke execute on function public.accept_network_invite(text, text) from anon;
revoke execute on function public.my_networks() from anon;
revoke execute on function public.receptionist_create_token(uuid) from anon;
revoke execute on function public.ghl_connection(uuid) from anon;
revoke execute on function public.ghl_save_connection(uuid, text, text, text) from anon;
revoke execute on function public.ghl_disconnect(uuid) from anon;
revoke execute on function public.ghl_record_error(uuid, text) from anon;

create index if not exists outreach_enrollments_ws_sequence_idx
  on public.outreach_enrollments (workspace_id, sequence_id);
create index if not exists training_videos_created_by_idx
  on public.training_videos (created_by);

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261230010000', 'h4a_db_hardening');

commit;

select 'Database hardening update applied' as result;
