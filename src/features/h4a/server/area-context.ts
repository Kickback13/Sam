import "server-only";

import { acsConfig, fetchAreaStats } from "../area/acs";
import type { FlagContext } from "../underwriting/flags";

type AreaContext = Pick<FlagContext, "areaMedianRent" | "areaZip" | "areaYear">;
const NONE: AreaContext = { areaMedianRent: null, areaZip: null, areaYear: null };

/**
 * The Census median rent for a ZIP, for the "rents well above the neighborhood" flag (ADR-078).
 * Free and keyless; the same day-cached request as the neighborhood card. Any failure → no flag.
 */
export async function areaFlagContext(zip: string | null | undefined): Promise<AreaContext> {
  const z = zip?.trim().slice(0, 5) ?? "";
  if (!/^\d{5}$/.test(z)) return NONE;
  const { key, base, year } = acsConfig();
  const stats = await fetchAreaStats(z, { base, year, key }).catch(() => null);
  if (!stats || stats.medianRent === null) return NONE;
  return { areaMedianRent: stats.medianRent, areaZip: stats.zip, areaYear: stats.year };
}

/** Same, for many ZIPs at once (one request per distinct ZIP). */
export async function areaFlagContexts(
  zips: (string | null | undefined)[],
): Promise<Map<string, AreaContext>> {
  const distinct = [...new Set(zips.map((z) => z?.trim().slice(0, 5) ?? "").filter(Boolean))];
  const out = new Map<string, AreaContext>();
  await Promise.all(distinct.map(async (z) => out.set(z, await areaFlagContext(z))));
  return out;
}
