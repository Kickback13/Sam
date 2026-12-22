import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/types";
import { createClient } from "@/lib/supabase/server";

/**
 * Properties (oldest first) that have a saved RentCast record naming an owner and no linked
 * owner yet (ADR-076). Null when the read fails.
 */
export async function propertiesWithRecordAndNoOwner(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
): Promise<string[] | null> {
  const { data: pulls, error } = await supabase
    .from("property_data_pulls")
    .select("property_id")
    .eq("workspace_id", workspaceId)
    .eq("kind", "record")
    .eq("status", "found")
    .not("property_id", "is", null)
    .not("payload->owner->names->0", "is", null)
    .limit(2000);
  if (error) return null;
  const ids = [...new Set((pulls ?? []).map((p) => p.property_id).filter((x): x is string => !!x))];
  if (!ids.length) return [];
  const out: string[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error: propError } = await supabase
      .from("properties")
      .select("id")
      .eq("workspace_id", workspaceId)
      .in("id", ids.slice(i, i + 200))
      .is("deleted_at", null)
      .is("owner_contact_id", null)
      .is("owner_company_id", null)
      .order("created_at", { ascending: true });
    if (propError) return null;
    out.push(...(data ?? []).map((p) => p.id));
  }
  return out;
}

export async function countRecordOwnersToLink(workspaceId: string): Promise<number> {
  const supabase = await createClient();
  return (await propertiesWithRecordAndNoOwner(supabase, workspaceId))?.length ?? 0;
}
