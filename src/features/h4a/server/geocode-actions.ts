"use server";

import { z } from "zod";

import { toJson } from "@/lib/db/json";
import { parseFieldSources, type FieldSources } from "@/lib/field-sources";
import type { ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import {
  CENSUS_SOURCE_LABEL,
  GeocodeError,
  geocodeAddress,
  oneLineAddress,
  type GeocodeMatch,
} from "../geocode/census";
import { censusPatch, GEOCODE_MISS_KEY } from "../geocode/patch";

/** Properties located per click of "Locate all": keeps one request well under the time limit. */
const BATCH = 25;
const CONCURRENCY = 5;

type PropertyRow = {
  id: string;
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  county: string | null;
  lat: number | string | null;
  lng: number | string | null;
  field_sources: unknown;
};

const COLUMNS = "id, address, city, state, zip, county, lat, lng, field_sources";

async function locateOne(
  ctx: NonNullable<Awaited<ReturnType<typeof actionContext>>>,
  workspaceId: string,
  p: PropertyRow,
): Promise<{ status: "found" | "not_found" | "no_address" | "kept"; match?: GeocodeMatch }> {
  const line = oneLineAddress(p);
  if (!line) return { status: "no_address" };
  const r = await geocodeAddress(line);
  if (r.status === "not_found") {
    // Remembered so "Locate all" moves on instead of asking about this address again.
    const sources: FieldSources = {
      ...parseFieldSources(p.field_sources),
      [GEOCODE_MISS_KEY]: {
        source: "census",
        label: `${CENSUS_SOURCE_LABEL}: no match for “${line}”`.slice(0, 300),
        url: null,
        fetched_at: new Date().toISOString(),
        user_id: ctx.user.id,
      },
    };
    await ctx.supabase
      .from("properties")
      .update({ field_sources: toJson(sources) })
      .eq("workspace_id", workspaceId)
      .eq("id", p.id);
    return { status: "not_found" };
  }
  const patch = censusPatch(p, r.match);
  const filled = Object.keys(patch);
  if (!filled.length) return { status: "kept", match: r.match };
  const now = new Date().toISOString();
  const sources: FieldSources = { ...parseFieldSources(p.field_sources) };
  delete sources[GEOCODE_MISS_KEY];
  for (const f of filled)
    sources[f] = {
      source: "census",
      label: `${CENSUS_SOURCE_LABEL} (matched “${r.match.matchedAddress}”)`.slice(0, 300),
      url: null,
      fetched_at: now,
      user_id: ctx.user.id,
    };
  const { error } = await ctx.supabase
    .from("properties")
    .update({ ...patch, field_sources: toJson(sources) })
    .eq("workspace_id", workspaceId)
    .eq("id", p.id);
  if (error) throw new Error(friendlyDbError(error));
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "property.located",
    entityType: "property",
    entityId: p.id,
    diff: { provider: "census", filled, county_geoid: r.match.countyGeoid },
  });
  return { status: "found", match: r.match };
}

const oneSchema = z.object({ workspaceId: z.uuid(), propertyId: z.uuid() });

export type LocateResult = {
  status: "found" | "not_found" | "kept";
  county: string | null;
  countyGeoid: string | null;
  matchedAddress: string | null;
};

/** Writers: look up one property's coordinates with the free Census geocoder. */
export async function locateProperty(
  input: z.input<typeof oneSchema>,
): Promise<ActionResult<LocateResult>> {
  const parsed = oneSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, propertyId } = parsed.data;
  const { data: p, error } = await ctx.supabase
    .from("properties")
    .select(COLUMNS)
    .eq("workspace_id", workspaceId)
    .eq("id", propertyId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) return { ok: false, error: friendlyDbError(error) };
  if (!p) return { ok: false, error: "Property not found." };
  try {
    const r = await locateOne(ctx, workspaceId, p);
    if (r.status === "no_address")
      return { ok: false, error: "Add the property's street address first." };
    revalidateWorkspace();
    return {
      ok: true,
      data: {
        status: r.status,
        county: r.match?.county ?? null,
        countyGeoid: r.match?.countyGeoid ?? null,
        matchedAddress: r.match?.matchedAddress ?? null,
      },
    };
  } catch (err) {
    const message =
      err instanceof GeocodeError || err instanceof Error ? err.message : "Lookup failed";
    return { ok: false, error: message };
  }
}

export type LocateManyResult = { located: number; notFound: number; failed: number; left: number };

/** Writers: locate up to 25 properties that have a street address but no coordinates. */
export async function locateMissingProperties(input: {
  workspaceId: string;
}): Promise<ActionResult<LocateManyResult>> {
  const ws = z.uuid().safeParse(input.workspaceId);
  if (!ws.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const workspaceId = ws.data;
  const missing = () =>
    ctx.supabase
      .from("properties")
      .select(COLUMNS, { count: "exact" })
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .is("lat", null)
      .not("address", "is", null)
      .neq("address", "")
      .is(`field_sources->${GEOCODE_MISS_KEY}`, null)
      .order("created_at", { ascending: true });
  const { data: rows, error } = await missing().limit(BATCH);
  if (error) return { ok: false, error: friendlyDbError(error) };
  const out: LocateManyResult = { located: 0, notFound: 0, failed: 0, left: 0 };
  const queue = [...(rows ?? [])];
  let lastError: string | null = null;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        try {
          const r = await locateOne(ctx, workspaceId, p);
          if (r.status === "found" || r.status === "kept") out.located += 1;
          else out.notFound += 1;
        } catch (err) {
          out.failed += 1;
          lastError = err instanceof Error ? err.message : "Lookup failed";
        }
      }
    }),
  );
  if (out.located + out.notFound === 0 && out.failed > 0)
    return { ok: false, error: lastError ?? "Lookup failed" };
  const { count } = await missing().limit(1);
  out.left = count ?? 0;
  revalidateWorkspace();
  return { ok: true, data: out };
}
