/**
 * HUD Fair Market Rents (ADR-070): the government's yearly rent standard per bedroom
 * count, and per ZIP code (Small Area FMRs) in metros like San Diego. Free from the
 * HUD USER API with a free token (huduser.gov → API → create a token). Off until
 * HUD_API_TOKEN is set. The parser is pure; the client takes `fetch` for tests.
 *
 * An FMR is the 40th-percentile **gross** rent (rent plus utilities) for a standard
 * unit: a reference for checking rent assumptions, not a rent estimate.
 */

export const HUD_API_BASE = "https://www.huduser.gov/hudapi/public";
export const HUD_SOURCE_LABEL = "HUD Fair Market Rents";

/** HUD county entity ids: state FIPS + county FIPS + "99999". */
const COUNTY_ENTITY: Record<string, string> = {
  "san diego": "0607399999",
  orange: "0605999999",
  riverside: "0606599999",
  "san bernardino": "0607199999",
  "los angeles": "0603799999",
  imperial: "0602599999",
};

export function hudEntityForCounty(county: string | null | undefined): string | null {
  const key = (county ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+county$/, "");
  return COUNTY_ENTITY[key] ?? null;
}

export function hudConfig(env: Record<string, string | undefined> = process.env): {
  token: string | null;
  base: string;
} {
  const token = env.HUD_API_TOKEN?.trim();
  return {
    token: token && token.length >= 20 ? token : null,
    base: (env.HUD_API_BASE || HUD_API_BASE).replace(/\/+$/, ""),
  };
}

export const BEDROOMS = ["Studio", "1 bed", "2 bed", "3 bed", "4 bed"] as const;

export type FmrRow = {
  /** ZIP for Small Area FMRs; null for the county/metro-wide figure. */
  zip: string | null;
  rents: (number | null)[]; // studio..4 bed, in BEDROOMS order
};

export type FmrArea = {
  year: string | null;
  areaName: string | null;
  smallArea: boolean;
  rows: FmrRow[];
};

const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const str = (v: unknown): string | null =>
  typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null;
const money = (v: unknown): number | null => {
  const n =
    typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[$,]/g, "")) : NaN;
  return Number.isFinite(n) && n > 0 && n < 100_000 ? Math.round(n) : null;
};
const KEYS = ["Efficiency", "One-Bedroom", "Two-Bedroom", "Three-Bedroom", "Four-Bedroom"];

function row(r: Record<string, unknown>): FmrRow {
  const zip = str(r.zip_code);
  return {
    zip: zip && /^\d{5}$/.test(zip) ? zip : null,
    rents: KEYS.map((k) => money(r[k])),
  };
}

/** Reads HUD's /fmr/data answer. `basicdata` is a list of ZIP rows in Small Area metros, else one object. */
export function parseFmrResponse(body: unknown): FmrArea | null {
  const data = obj(obj(body)?.data);
  if (!data) return null;
  const basic = data.basicdata;
  const rows = (Array.isArray(basic) ? basic : [basic])
    .map(obj)
    .filter((r): r is Record<string, unknown> => r !== null)
    .map(row)
    .filter((r) => r.rents.some((x) => x !== null));
  if (!rows.length) return null;
  return {
    year: str(data.year),
    areaName: str(data.metro_name) ?? str(data.area_name) ?? str(data.county_name),
    smallArea: str(data.smallarea_status) === "1" || rows.some((r) => r.zip !== null),
    rows,
  };
}

/** The row for a ZIP in a Small Area metro, else the area-wide row. */
export function fmrFor(area: FmrArea, zip: string | null): { row: FmrRow; byZip: boolean } | null {
  if (zip) {
    const hit = area.rows.find((r) => r.zip === zip);
    if (hit) return { row: hit, byZip: true };
  }
  const wide = area.rows.find((r) => r.zip === null);
  return wide ? { row: wide, byZip: false } : null;
}

export class HudError extends Error {}

export async function fetchFmr(
  entity: string,
  opts: { token: string; base?: string; fetch?: typeof fetch },
): Promise<FmrArea | null> {
  const doFetch = opts.fetch ?? fetch;
  let res: Response;
  try {
    res = await doFetch(`${opts.base ?? HUD_API_BASE}/fmr/data/${encodeURIComponent(entity)}`, {
      headers: { authorization: `Bearer ${opts.token}`, accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      // Fair Market Rents change once a year; one fetch a day is plenty.
      next: { revalidate: 86_400 },
    });
  } catch {
    throw new HudError("HUD's rent data didn't answer. Try again later.");
  }
  if (res.status === 401 || res.status === 403)
    throw new HudError("HUD refused the token. Check HUD_API_TOKEN.");
  if (!res.ok) throw new HudError(`HUD's rent data answered ${res.status}.`);
  try {
    return parseFmrResponse(await res.json());
  } catch {
    throw new HudError("HUD sent an answer the app couldn't read.");
  }
}
