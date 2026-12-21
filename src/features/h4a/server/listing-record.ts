"use server";

import { z } from "zod";

import { toJson } from "@/lib/db/json";
import type { ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import {
  addressQuery,
  pickRecord,
  RentCastClient,
  RentCastError,
  rentcastBaseUrl,
} from "../property-data/rentcast";

const schema = z.object({ workspaceId: z.uuid(), listingId: z.uuid() });

export type ListingCheckResult = { status: "found" | "not_found"; used: number; limit: number };

/**
 * One RentCast property-record request for a Deal Finder listing (ADR-072). Counts against the
 * monthly limit like any other request; the answer is kept in property_data_pulls (listing_id).
 * It changes nothing on the listing: a person still marks it verified or mismatched.
 */
export async function checkListingRecord(
  input: z.input<typeof schema>,
): Promise<ActionResult<ListingCheckResult>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, listingId } = parsed.data;

  const { data: listing, error: listingError } = await ctx.supabase
    .from("h4a_listings")
    .select("id, address, city, state, zip")
    .eq("workspace_id", workspaceId)
    .eq("id", listingId)
    .maybeSingle();
  if (listingError) return { ok: false, error: friendlyDbError(listingError) };
  if (!listing) return { ok: false, error: "Listing not found." };
  if (!listing.address.trim()) return { ok: false, error: "The listing has no street address." };

  const { data: claim, error: claimError } = await ctx.supabase.rpc("data_api_claim", {
    p_workspace_id: workspaceId,
  });
  if (claimError) return { ok: false, error: claimError.message || friendlyDbError(claimError) };
  const access = claim?.[0];
  if (!access?.api_key) return { ok: false, error: "The property data service isn't connected." };

  const log = async (
    status: "found" | "not_found" | "error",
    payload: unknown,
    message?: string,
  ) => {
    const { error } = await ctx.supabase.from("property_data_pulls").insert({
      workspace_id: workspaceId,
      listing_id: listingId,
      provider: "rentcast",
      kind: "record",
      status,
      payload: payload === null ? null : toJson(payload),
      message: message?.slice(0, 500) ?? null,
      fetched_by: ctx.user.id,
    });
    if (error) console.error("property_data_pulls insert failed", { code: error.code });
  };

  const client = new RentCastClient(access.api_key, fetch, rentcastBaseUrl());
  const done = (status: ListingCheckResult["status"]): ActionResult<ListingCheckResult> => {
    revalidateWorkspace();
    return { ok: true, data: { status, used: access.used + 1, limit: access.monthly_limit } };
  };
  try {
    const records = await client.propertyRecords(addressQuery(listing));
    const match = pickRecord(Array.isArray(records) ? records : [], listing.zip);
    await (match
      ? log("found", match)
      : log("not_found", null, "RentCast has no record for this address."));
    await writeAudit(ctx.supabase, {
      workspaceId,
      actorId: ctx.user.id,
      action: "listing.record_checked",
      entityType: "listing",
      entityId: listingId,
      diff: { provider: "rentcast", found: Boolean(match) },
    });
    return done(match ? "found" : "not_found");
  } catch (err) {
    if (err instanceof RentCastError) {
      if (err.kind === "not_found") {
        await log("not_found", null, err.message);
        return done("not_found");
      }
      await log("error", null, err.message);
      if (err.kind === "auth")
        await ctx.supabase.rpc("data_api_record_error", {
          p_workspace_id: workspaceId,
          p_message: err.message,
        });
      return { ok: false, error: err.message };
    }
    console.error("RentCast listing check failed", err instanceof Error ? err.message : err);
    return { ok: false, error: "Something went wrong checking the record." };
  }
}
