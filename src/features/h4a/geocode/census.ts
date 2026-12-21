/**
 * US Census Geocoder (ADR-069): free, public, no account or key. Turns a street address
 * into coordinates and the county it sits in. Docs: geocoding.geo.census.gov (Census
 * Bureau, public domain). The parser is pure; the client takes `fetch` so tests and e2e
 * never call the Census.
 */

export const CENSUS_GEOCODER_BASE = "https://geocoding.geo.census.gov/geocoder";
export const CENSUS_SOURCE_LABEL = "US Census Geocoder";
/** San Diego County's FIPS code (state 06, county 073). */
export const SAN_DIEGO_COUNTY_GEOID = "06073";

export function censusBaseUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.CENSUS_GEOCODER_BASE || CENSUS_GEOCODER_BASE).replace(/\/+$/, "");
}

export type GeocodeMatch = {
  lat: number;
  lng: number;
  matchedAddress: string;
  zip: string | null;
  /** "San Diego" (without "County"), when the Census returned one. */
  county: string | null;
  countyGeoid: string | null;
};

export type GeocodeResult = { status: "found"; match: GeocodeMatch } | { status: "not_found" };

export class GeocodeError extends Error {}

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** One line for the Census: "street, city, state zip". Needs at least the street. */
export function oneLineAddress(p: {
  address: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
}): string | null {
  const street = p.address?.trim();
  if (!street) return null;
  const tail = [p.state?.trim(), p.zip?.trim()].filter(Boolean).join(" ");
  return [street, p.city?.trim(), tail].filter(Boolean).join(", ");
}

/** Reads the Census JSON. Takes the first match; anything malformed counts as no match. */
export function parseCensusResponse(body: unknown): GeocodeResult {
  const result = obj(obj(body)?.result);
  const matches = Array.isArray(result?.addressMatches) ? result.addressMatches : [];
  const m = obj(matches[0]);
  const coords = obj(m?.coordinates);
  const lng = num(coords?.x);
  const lat = num(coords?.y);
  if (!m || lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return { status: "not_found" };
  const parts = obj(m.addressComponents);
  const counties = obj(m.geographies)?.Counties;
  const county = obj(Array.isArray(counties) ? counties[0] : null);
  const countyName = str(county?.BASENAME) ?? str(county?.NAME)?.replace(/\s+County$/i, "") ?? null;
  const zip = str(parts?.zip);
  return {
    status: "found",
    match: {
      lat: Math.round(lat * 1e6) / 1e6,
      lng: Math.round(lng * 1e6) / 1e6,
      matchedAddress: str(m.matchedAddress) ?? "",
      zip: zip && /^\d{5}$/.test(zip) ? zip : null,
      county: countyName,
      countyGeoid: str(county?.GEOID),
    },
  };
}

export function censusUrl(base: string, address: string): string {
  const q = new URLSearchParams({
    address,
    benchmark: "Public_AR_Current",
    vintage: "Current_Current",
    layers: "Counties",
    format: "json",
  });
  return `${base}/geographies/onelineaddress?${q.toString()}`;
}

/** One lookup. Throws GeocodeError when the Census can't be reached or answers badly. */
export async function geocodeAddress(
  address: string,
  opts: { fetch?: typeof fetch; base?: string; timeoutMs?: number } = {},
): Promise<GeocodeResult> {
  const doFetch = opts.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(censusUrl(opts.base ?? censusBaseUrl(), address), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(opts.timeoutMs ?? 10_000),
      cache: "no-store",
    });
  } catch {
    throw new GeocodeError("The Census geocoder didn't answer. Try again in a minute.");
  }
  if (!res.ok)
    throw new GeocodeError(`The Census geocoder answered ${res.status}. Try again later.`);
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw new GeocodeError("The Census geocoder sent an answer the app couldn't read.");
  }
  return parseCensusResponse(body);
}

/** Google Maps link for coordinates (opens in the person's browser; no key, no tracking). */
export function mapsLink(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}
