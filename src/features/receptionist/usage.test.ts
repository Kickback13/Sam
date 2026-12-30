import { describe, expect, it } from "vitest";

import {
  DEFAULT_MONTHLY_MINUTES,
  nextReset,
  periodStart,
  planConfig,
  toMinutes,
  usageLevel,
  zonedMidnight,
} from "./usage";

describe("planConfig", () => {
  it("defaults to the free plan, resetting on the 1st", () => {
    expect(planConfig({})).toEqual({ monthlyMinutes: DEFAULT_MONTHLY_MINUTES, resetDay: 1 });
  });
  it("reads valid values", () => {
    expect(planConfig({ ELEVENLABS_MONTHLY_MINUTES: " 250 ", ELEVENLABS_RESET_DAY: "14" })).toEqual(
      { monthlyMinutes: 250, resetDay: 14 },
    );
  });
  it("ignores bad values", () => {
    for (const [m, d] of [
      ["0", "0"],
      ["-5", "29"],
      ["abc", "1.5"],
      ["2.5", "31"],
    ])
      expect(planConfig({ ELEVENLABS_MONTHLY_MINUTES: m, ELEVENLABS_RESET_DAY: d })).toEqual({
        monthlyMinutes: 15,
        resetDay: 1,
      });
  });
});

describe("zonedMidnight", () => {
  it("is 08:00Z in Pacific winter and 07:00Z in Pacific summer", () => {
    expect(zonedMidnight(2026, 12, 1, "America/Los_Angeles").toISOString()).toBe(
      "2026-12-01T08:00:00.000Z",
    );
    expect(zonedMidnight(2026, 7, 1, "America/Los_Angeles").toISOString()).toBe(
      "2026-07-01T07:00:00.000Z",
    );
  });
  it("handles the day daylight saving starts", () => {
    expect(zonedMidnight(2027, 3, 14, "America/Los_Angeles").toISOString()).toBe(
      "2027-03-14T08:00:00.000Z",
    );
  });
});

describe("periodStart / nextReset", () => {
  it("starts on the 1st of this month, Pacific", () => {
    const now = new Date("2026-12-30T18:00:00Z");
    expect(periodStart(now, 1).toISOString()).toBe("2026-12-01T08:00:00.000Z");
    expect(nextReset(now, 1)).toBe("2027-01-01");
  });
  it("uses the Pacific date, not UTC, near midnight", () => {
    // 05:00Z on Jan 1 is still Dec 31 in San Diego.
    const now = new Date("2027-01-01T05:00:00Z");
    expect(periodStart(now, 1).toISOString()).toBe("2026-12-01T08:00:00.000Z");
  });
  it("goes back a month before the reset day, across the year", () => {
    const now = new Date("2027-01-05T18:00:00Z");
    expect(periodStart(now, 14).toISOString()).toBe("2026-12-14T08:00:00.000Z");
    expect(nextReset(now, 14)).toBe("2027-01-14");
  });
  it("counts the reset day itself as the new period", () => {
    const now = new Date("2026-12-14T09:00:00Z");
    expect(periodStart(now, 14).toISOString()).toBe("2026-12-14T08:00:00.000Z");
  });
});

describe("usageLevel / toMinutes", () => {
  it("warns from 80% and is over at 100%", () => {
    expect(usageLevel(0, 15)).toBe("ok");
    expect(usageLevel(719, 15)).toBe("ok");
    expect(usageLevel(720, 15)).toBe("warn");
    expect(usageLevel(899, 15)).toBe("warn");
    expect(usageLevel(900, 15)).toBe("over");
  });
  it("rounds minutes up", () => {
    expect(toMinutes(0)).toBe(0);
    expect(toMinutes(1)).toBe(1);
    expect(toMinutes(60)).toBe(1);
    expect(toMinutes(61)).toBe(2);
    expect(toMinutes(-3)).toBe(0);
  });
});
