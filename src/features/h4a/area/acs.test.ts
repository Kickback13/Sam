import { describe, expect, it } from "vitest";

import { ACS_VARIABLES, acsConfig, fetchAreaStats, parseAcsResponse } from "./acs";

const v = ACS_VARIABLES;
const header = [...Object.values(v), "zip code tabulation area"];
const row = (o: Partial<Record<keyof typeof v, string>>) => [
  ...(Object.keys(v) as (keyof typeof v)[]).map((k) => o[k] ?? null),
  "92104",
];

const good = [
  header,
  row({
    population: "45000",
    medianIncome: "71500",
    medianRent: "1890",
    medianValue: "-666666666",
    occupied: "20000",
    renterOccupied: "15000",
    housingUnits: "21000",
    vacant: "1000",
  }),
];

describe("Census ACS by ZIP", () => {
  it("reads figures, shares and the no-estimate sentinel", () => {
    expect(parseAcsResponse(good, "92104", 2024)).toEqual({
      zip: "92104",
      year: 2024,
      population: 45000,
      medianIncome: 71500,
      medianRent: 1890,
      medianValue: null,
      housingUnits: 21000,
      renterShare: 0.75,
      vacancyRate: 1000 / 21000,
    });
    expect(parseAcsResponse([header, row({})], "92104", 2024)).toBeNull();
    expect(parseAcsResponse({ error: "x" }, "92104", 2024)).toBeNull();
  });

  it("config: key optional, year override, base trimmed", () => {
    expect(acsConfig({})).toMatchObject({
      key: null,
      year: 2024,
      base: "https://api.census.gov/data",
    });
    expect(
      acsConfig({ CENSUS_API_KEY: "short", ACS_YEAR: "2023", ACS_API_BASE: "http://x/" }),
    ).toEqual({
      key: null,
      year: 2023,
      base: "http://x",
    });
  });

  it("falls back a year when the newest release isn't out, and sends no key when there is none", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(u);
      return u.includes("/2024/")
        ? new Response("not found", { status: 404 })
        : new Response(JSON.stringify(good), { status: 200 });
    }) as unknown as typeof fetch;
    const s = await fetchAreaStats("92104", { base: "http://m", year: 2024, fetch: f });
    expect(s?.year).toBe(2023);
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain("for=zip+code+tabulation+area%3A92104");
    expect(urls[1]).not.toContain("key=");
    expect(await fetchAreaStats("abc", { fetch: f })).toBeNull();
  });

  it("no data for a ZIP is null, not an error", async () => {
    const f = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    expect(await fetchAreaStats("00000", { fetch: f })).toBeNull();
  });
});
