import { parseFieldSources } from "@/lib/field-sources";

import type { GeocodeMatch } from "./census";

/**
 * field_sources key that remembers "the Census had no match for this address", so the
 * bulk lookup skips it until someone edits the address or locates it by hand.
 */
export const GEOCODE_MISS_KEY = "geocode_miss";

/**
 * What a Census match may change (ADR-069): coordinates when they're blank or came from
 * the Census before; ZIP and county only when blank. Entered, imported and RentCast
 * values are never overwritten.
 */
export function censusPatch(
  p: {
    zip: string | null;
    county: string | null;
    lat: number | string | null;
    lng: number | string | null;
    field_sources: unknown;
  },
  m: GeocodeMatch,
): Record<string, string | number> {
  const sources = parseFieldSources(p.field_sources);
  const patch: Record<string, string | number> = {};
  const replaceable = (f: "lat" | "lng") =>
    p[f] === null || p[f] === "" || sources[f]?.source === "census";
  if (replaceable("lat") && replaceable("lng")) {
    patch.lat = m.lat;
    patch.lng = m.lng;
  }
  if (!p.zip?.trim() && m.zip) patch.zip = m.zip;
  if (!p.county?.trim() && m.county) patch.county = m.county;
  return patch;
}
