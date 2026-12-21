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
