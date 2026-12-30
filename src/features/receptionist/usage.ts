/**
 * AI receptionist minutes meter. The voice service (ElevenLabs) bills call minutes per account,
 * and both businesses' agents share one account, so the meter counts the AI-answered calls of
 * every business the viewer can see (demo workspaces excluded).
 *
 *   ELEVENLABS_MONTHLY_MINUTES  optional: minutes in the plan (default 15, the free plan).
 *   ELEVENLABS_RESET_DAY        optional: day of the month the plan's minutes reset (1–28,
 *                               default 1), counted in Pacific time.
 *
 * The app's call lengths are close to, not exactly, what ElevenLabs counts (a forwarded call's
 * length can include a few seconds of ringing), so the page says "about".
 */
export const DEFAULT_MONTHLY_MINUTES = 15;
export const USAGE_TIME_ZONE = "America/Los_Angeles";

export type PlanConfig = { monthlyMinutes: number; resetDay: number };

export function planConfig(env: Record<string, string | undefined> = process.env): PlanConfig {
  const minutes = Number(env.ELEVENLABS_MONTHLY_MINUTES?.trim());
  const day = Number(env.ELEVENLABS_RESET_DAY?.trim());
  return {
    monthlyMinutes:
      Number.isInteger(minutes) && minutes > 0 && minutes <= 1_000_000
        ? minutes
        : DEFAULT_MONTHLY_MINUTES,
    resetDay: Number.isInteger(day) && day >= 1 && day <= 28 ? day : 1,
  };
}

function ymdIn(now: Date, timeZone: string): [number, number, number] {
  const [y, m, d] = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(now)
    .split("-")
    .map(Number);
  return [y, m, d];
}

/** Minutes `timeZone` is ahead of UTC at `at` (negative west of Greenwich). */
function offsetMinutes(at: Date, timeZone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** The instant of local midnight on y-m-d in `timeZone`. */
export function zonedMidnight(y: number, m: number, d: number, timeZone: string): Date {
  const guess = new Date(Date.UTC(y, m - 1, d));
  const first = new Date(guess.getTime() - offsetMinutes(guess, timeZone) * 60_000);
  // Re-check once: the offset can differ on either side of a daylight-saving change.
  return new Date(guess.getTime() - offsetMinutes(first, timeZone) * 60_000);
}

/** When the current plan period began: the last reset day at local midnight. */
export function periodStart(now: Date, resetDay: number, timeZone = USAGE_TIME_ZONE): Date {
  const [y, m, d] = ymdIn(now, timeZone);
  let year = y;
  let month = m;
  if (d < resetDay) {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return zonedMidnight(year, month, resetDay, timeZone);
}

/** The next reset, as "YYYY-MM-DD" (for "resets on …"). */
export function nextReset(now: Date, resetDay: number, timeZone = USAGE_TIME_ZONE): string {
  const start = periodStart(now, resetDay, timeZone);
  const [y, m] = ymdIn(new Date(start.getTime() + 12 * 3_600_000), timeZone);
  const year = m === 12 ? y + 1 : y;
  const month = m === 12 ? 1 : m + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(resetDay).padStart(2, "0")}`;
}

export type UsageLevel = "ok" | "warn" | "over";

/** ok below 80% of the plan, warn from 80%, over at 100%. */
export function usageLevel(usedSecs: number, monthlyMinutes: number): UsageLevel {
  const limit = monthlyMinutes * 60;
  if (usedSecs >= limit) return "over";
  if (usedSecs >= limit * 0.8) return "warn";
  return "ok";
}

/** Whole minutes, rounded up (a 10-second call still uses part of a minute). */
export const toMinutes = (secs: number) => Math.ceil(Math.max(0, secs) / 60);
