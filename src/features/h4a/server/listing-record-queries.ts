import "server-only";

import { createClient } from "@/lib/supabase/server";

import type { RentCastProperty } from "../property-data/rentcast";

export type ListingRecordCheck =
  | { status: "found"; record: RentCastProperty; fetchedAt: string }
  | { status: "not_found"; message: string | null; fetchedAt: string };

/** The latest property-record check for a listing (ADR-072), or null if never checked. */
export async function getListingRecordCheck(
  workspaceId: string,
  listingId: string,
): Promise<ListingRecordCheck | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("property_data_pulls")
    .select("status, payload, message, fetched_at")
    .eq("workspace_id", workspaceId)
    .eq("listing_id", listingId)
    .neq("status", "error")
    .order("fetched_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  if (data.status === "found" && data.payload && typeof data.payload === "object")
    return {
      status: "found",
      record: data.payload as unknown as RentCastProperty,
      fetchedAt: data.fetched_at,
    };
  return { status: "not_found", message: data.message, fetchedAt: data.fetched_at };
}
