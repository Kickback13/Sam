/**
 * Market interest rates from FRED, the St. Louis Fed's free data service (ADR-075): a
 * reference next to the loan assumptions on deal analysis. Off until FRED_API_KEY (free,
 * fredaccount.stlouisfed.org) is set. The parser is pure; the client takes `fetch` for tests.
 */

export const FRED_API_BASE = "https://api.stlouisfed.org/fred";
export const FRED_SOURCE_LABEL = "Federal Reserve Bank of St. Louis (FRED)";

export const RATE_SERIES = [
  { id: "DGS10", label: "10-year Treasury", note: "daily" },
  { id: "MORTGAGE30US", label: "30-year fixed mortgage (average)", note: "weekly, Freddie Mac" },
  { id: "SOFR", label: "SOFR", note: "daily, floating-rate benchmark" },
] as const;

export type RateSeriesId = (typeof RATE_SERIES)[number]["id"];
export type RateReading = { id: RateSeriesId; value: number | null; date: string | null };

export function fredConfig(env: Record<string, string | undefined> = process.env): {
  key: string | null;
  base: string;
} {
  const key = env.FRED_API_KEY?.trim();
  return {
    key: key && /^[a-z0-9]{32}$/i.test(key) ? key : null,
    base: (env.FRED_API_BASE || FRED_API_BASE).replace(/\/+$/, ""),
  };
}

/** The newest observation with a number (FRED writes "." for a day with no value). */
export function parseObservations(body: unknown): { value: number | null; date: string | null } {
  const list =
    body &&
    typeof body === "object" &&
    Array.isArray((body as { observations?: unknown }).observations)
      ? ((body as { observations: unknown[] }).observations as Record<string, unknown>[])
      : [];
  for (const o of list) {
    const n = typeof o?.value === "string" ? Number(o.value) : NaN;
    const date = typeof o?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : null;
    if (Number.isFinite(n) && n > -5 && n < 50 && date) return { value: n, date };
  }
  return { value: null, date: null };
}

export class FredError extends Error {}

export async function fetchRate(
  id: RateSeriesId,
  opts: { key: string; base?: string; fetch?: typeof fetch },
): Promise<RateReading> {
  const doFetch = opts.fetch ?? fetch;
  const q = new URLSearchParams({
    series_id: id,
    api_key: opts.key,
    file_type: "json",
    sort_order: "desc",
    limit: "10",
  });
  let res: Response;
  try {
    res = await doFetch(`${opts.base ?? FRED_API_BASE}/series/observations?${q.toString()}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      // Rates post once a day (weekly for mortgages); refresh every few hours.
      next: { revalidate: 21_600 },
    });
  } catch {
    throw new FredError("FRED didn't answer. Try again later.");
  }
  if (res.status === 400 || res.status === 401 || res.status === 403)
    throw new FredError("FRED refused the key. Check FRED_API_KEY.");
  if (!res.ok) throw new FredError(`FRED answered ${res.status}.`);
  try {
    return { id, ...parseObservations(await res.json()) };
  } catch {
    throw new FredError("FRED sent an answer the app couldn't read.");
  }
}

/** All series in parallel; one failing series doesn't hide the others. */
export async function fetchRates(opts: {
  key: string;
  base?: string;
  fetch?: typeof fetch;
}): Promise<{ readings: RateReading[]; error: string | null }> {
  const settled = await Promise.allSettled(RATE_SERIES.map((s) => fetchRate(s.id, opts)));
  const readings: RateReading[] = [];
  let error: string | null = null;
  settled.forEach((r, i) => {
    if (r.status === "fulfilled") readings.push(r.value);
    else {
      readings.push({ id: RATE_SERIES[i].id, value: null, date: null });
      error ??= r.reason instanceof FredError ? r.reason.message : "FRED couldn't be reached.";
    }
  });
  return { readings, error };
}
