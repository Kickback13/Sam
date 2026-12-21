import "server-only";

import { createClient } from "@/lib/supabase/server";

import { GEOCODE_MISS_KEY } from "../geocode/patch";

/** Properties with a street address, no coordinates, and no earlier "no Census match" (ADR-069). */
export async function countPropertiesToLocate(workspaceId: string): Promise<number> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("properties")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .is("deleted_at", null)
    .is("lat", null)
    .not("address", "is", null)
    .neq("address", "")
    .is(`field_sources->${GEOCODE_MISS_KEY}`, null);
  if (error) throw error;
  return count ?? 0;
}
