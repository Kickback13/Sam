/**
 * Neighborhood figures for a ZIP from the US Census American Community Survey (ADR-074):
 * median gross rent, median household income, renter share, vacancy, median home value and
 * population, from the 5-year estimates by ZIP Code Tabulation Area. Free: the Census API
 * works without a key at low volume; CENSUS_API_KEY (also free) raises the limit.
 * The parser is pure; the client takes `fetch` for tests.
 */

export const ACS_API_BASE = "https://api.census.gov/data";
export const ACS_SOURCE_LABEL = "US Census ACS 5-year estimates";
/** The newest 5-year release the app asks for first; it falls back one year if it isn't out. */
export const ACS_DEFAULT_YEAR = 2024;

export const ACS_VARIABLES = {
  population: "B01003_001E",
  medianIncome: "B19013_001E",
  medianRent: "B25064_001E",
  medianValue: "B25077_001E",
  occupied: "B25003_001E",
  renterOccupied: "B25003_003E",
  housingUnits: "B25002_001E",
  vacant: "B25002_003E",
} as const;

export type AreaStats = {
  zip: string;
  year: number;
  population: number | null;
  medianIncome: number | null;
  medianRent: number | null;
  medianValue: number | null;
  housingUnits: number | null;
  /** 0–1 */
  renterShare: number | null;
  /** 0–1 */
  vacancyRate: number | null;
};

export function acsConfig(env: Record<string, string | undefined> = process.env): {
  key: string | null;
  base: string;
  year: number;
} {
  const key = env.CENSUS_API_KEY?.trim();
  const year = Number(env.ACS_YEAR);
  return {
    key: key && key.length >= 20 ? key : null,
    base: (env.ACS_API_BASE || ACS_API_BASE).replace(/\/+$/, ""),
    year: Number.isInteger(year) && year >= 2015 && year <= 2100 ? year : ACS_DEFAULT_YEAR,
  };
}

/** Census writes "no estimate" as large negative sentinels (-666666666 and friends). */
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const share = (part: number | null, whole: number | null): number | null =>
  part !== null && whole ? Math.min(1, part / whole) : null;

/** Reads the Census answer: a header row then one row of values. */
export function parseAcsResponse(body: unknown, zip: string, year: number): AreaStats | null {
  if (!Array.isArray(body) || body.length < 2) return null;
  const [header, values] = body as unknown[][];
  if (!Array.isArray(header) || !Array.isArray(values)) return null;
  const get = (name: string) => {
    const i = header.indexOf(name);
    return i < 0 ? null : num(values[i]);
  };
  const v = ACS_VARIABLES;
  const occupied = get(v.occupied);
  const units = get(v.housingUnits);
  const stats: AreaStats = {
    zip,
    year,
    population: get(v.population),
    medianIncome: get(v.medianIncome),
    medianRent: get(v.medianRent),
    medianValue: get(v.medianValue),
    housingUnits: units,
    renterShare: share(get(v.renterOccupied), occupied),
    vacancyRate: share(get(v.vacant), units),
  };
  const any = Object.entries(stats).some(([k, x]) => k !== "zip" && k !== "year" && x !== null);
  return any ? stats : null;
}

export class AcsError extends Error {}

function url(base: string, year: number, zip: string, key: string | null) {
  const q = new URLSearchParams({
    get: Object.values(ACS_VARIABLES).join(","),
    for: `zip code tabulation area:${zip}`,
  });
  if (key) q.set("key", key);
  return `${base}/${year}/acs/acs5?${q.toString()}`;
}

/** One request (two if the newest year isn't published yet). Null when the ZIP has no data. */
export async function fetchAreaStats(
  zip: string,
  opts: { base?: string; year?: number; key?: string | null; fetch?: typeof fetch } = {},
): Promise<AreaStats | null> {
  if (!/^\d{5}$/.test(zip)) return null;
  const doFetch = opts.fetch ?? fetch;
  const base = opts.base ?? ACS_API_BASE;
  const first = opts.year ?? ACS_DEFAULT_YEAR;
  for (const year of [first, first - 1]) {
    let res: Response;
    try {
      res = await doFetch(url(base, year, zip, opts.key ?? null), {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
        // ACS estimates change once a year; one fetch a day is plenty.
        next: { revalidate: 86_400 },
      });
    } catch {
      throw new AcsError("The Census didn't answer. Try again later.");
    }
    // 404: that year's release isn't out yet; try the year before.
    if (res.status === 404 && year === first) continue;
    // 204: the Census has no row for this ZIP.
    if (res.status === 204) return null;
    if (res.status === 400 || res.status === 404) return null;
    if (res.status === 401 || res.status === 403)
      throw new AcsError("The Census refused the key. Check CENSUS_API_KEY.");
    if (!res.ok) throw new AcsError(`The Census answered ${res.status}.`);
    try {
      const text = await res.text();
      return text.trim() ? parseAcsResponse(JSON.parse(text), zip, year) : null;
    } catch {
      throw new AcsError("The Census sent an answer the app couldn't read.");
    }
  }
  return null;
}
