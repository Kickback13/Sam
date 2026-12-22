import { describe, expect, it } from "vitest";

import { fetchRates, fredConfig, parseObservations } from "./fred";

const KEY = "abcdef0123456789abcdef0123456789";

describe("FRED rates", () => {
  it("takes the newest numeric observation, skipping FRED's '.' gaps", () => {
    expect(
      parseObservations({
        observations: [
          { date: "2026-12-21", value: "." },
          { date: "2026-12-18", value: "4.12" },
          { date: "2026-12-17", value: "4.10" },
        ],
      }),
    ).toEqual({ value: 4.12, date: "2026-12-18" });
    expect(parseObservations({ observations: [] })).toEqual({ value: null, date: null });
    expect(parseObservations("nope")).toEqual({ value: null, date: null });
  });

  it("needs a 32-character key; base is overridable", () => {
    expect(fredConfig({}).key).toBeNull();
    expect(fredConfig({ FRED_API_KEY: "short" }).key).toBeNull();
    expect(fredConfig({ FRED_API_KEY: KEY, FRED_API_BASE: "http://m/" })).toEqual({
      key: KEY,
      base: "http://m",
    });
  });

  it("fetches every series; one failure doesn't hide the rest", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => {
      urls.push(u);
      if (u.includes("series_id=SOFR")) return new Response("down", { status: 500 });
      return new Response(
        JSON.stringify({ observations: [{ date: "2026-12-18", value: "4.12" }] }),
      );
    }) as unknown as typeof fetch;
    const r = await fetchRates({ key: KEY, base: "http://m", fetch: f });
    expect(r.readings.map((x) => [x.id, x.value])).toEqual([
      ["DGS10", 4.12],
      ["MORTGAGE30US", 4.12],
      ["SOFR", null],
    ]);
    expect(r.error).toBe("FRED answered 500.");
    expect(urls[0]).toContain("http://m/series/observations?series_id=DGS10");
    expect(urls[0]).toContain("sort_order=desc");
  });

  it("a refused key says so", async () => {
    const f = (async () => new Response("bad", { status: 400 })) as unknown as typeof fetch;
    expect((await fetchRates({ key: KEY, fetch: f })).error).toBe(
      "FRED refused the key. Check FRED_API_KEY.",
    );
  });
});
