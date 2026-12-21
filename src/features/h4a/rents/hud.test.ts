import { describe, expect, it } from "vitest";

import { fetchFmr, fmrFor, hudConfig, hudEntityForCounty, HudError, parseFmrResponse } from "./hud";

const SMALL_AREA = {
  data: {
    county_name: "San Diego County",
    metro_name: "San Diego-Chula Vista-Carlsbad, CA MSA",
    smallarea_status: "1",
    year: "2026",
    basicdata: [
      {
        zip_code: "92104",
        Efficiency: 2010,
        "One-Bedroom": 2240,
        "Two-Bedroom": 2860,
        "Three-Bedroom": 3830,
        "Four-Bedroom": 4400,
        "FMR Percentile": 40,
      },
      { zip_code: "92105", Efficiency: "1,800", "One-Bedroom": 2000 },
    ],
  },
};

describe("HUD fair market rents", () => {
  it("maps county names to HUD entity ids", () => {
    expect(hudEntityForCounty("San Diego")).toBe("0607399999");
    expect(hudEntityForCounty("San Diego County")).toBe("0607399999");
    expect(hudEntityForCounty("Kern")).toBeNull();
    expect(hudEntityForCounty(null)).toBeNull();
  });

  it("is off without a real token", () => {
    expect(hudConfig({}).token).toBeNull();
    expect(hudConfig({ HUD_API_TOKEN: "short" }).token).toBeNull();
    expect(hudConfig({ HUD_API_TOKEN: "x".repeat(40) }).token).toBe("x".repeat(40));
    expect(hudConfig({ HUD_API_BASE: "http://mock/" }).base).toBe("http://mock");
  });

  it("reads Small Area rows by ZIP", () => {
    const area = parseFmrResponse(SMALL_AREA)!;
    expect(area.smallArea).toBe(true);
    expect(area.year).toBe("2026");
    expect(area.areaName).toBe("San Diego-Chula Vista-Carlsbad, CA MSA");
    expect(fmrFor(area, "92104")).toEqual({
      row: { zip: "92104", rents: [2010, 2240, 2860, 3830, 4400] },
      byZip: true,
    });
    expect(fmrFor(area, "92105")?.row.rents).toEqual([1800, 2000, null, null, null]);
    expect(fmrFor(area, "90210")).toBeNull();
  });

  it("reads an area-wide answer", () => {
    const area = parseFmrResponse({
      data: {
        area_name: "Kern County",
        smallarea_status: "0",
        basicdata: { Efficiency: 1000, "One-Bedroom": 1100, "Two-Bedroom": 1400 },
      },
    })!;
    expect(area.smallArea).toBe(false);
    expect(fmrFor(area, "93301")).toEqual({
      row: { zip: null, rents: [1000, 1100, 1400, null, null] },
      byZip: false,
    });
  });

  it("treats empty or odd answers as nothing", () => {
    expect(parseFmrResponse(null)).toBeNull();
    expect(parseFmrResponse({ data: { basicdata: [] } })).toBeNull();
    expect(parseFmrResponse({ data: { basicdata: [{ zip_code: "92104" }] } })).toBeNull();
  });

  it("sends the token and explains failures", async () => {
    let auth = "";
    const ok = ((_: string, init?: RequestInit) => {
      auth = new Headers(init?.headers).get("authorization") ?? "";
      return Promise.resolve(Response.json(SMALL_AREA));
    }) as unknown as typeof fetch;
    expect(
      (await fetchFmr("0607399999", { token: "t0k", base: "http://x", fetch: ok }))?.year,
    ).toBe("2026");
    expect(auth).toBe("Bearer t0k");
    const denied = (() =>
      Promise.resolve(new Response("", { status: 401 }))) as unknown as typeof fetch;
    await expect(fetchFmr("e", { token: "t", base: "http://x", fetch: denied })).rejects.toThrow(
      "refused the token",
    );
    const down = (() => Promise.reject(new Error("x"))) as unknown as typeof fetch;
    await expect(
      fetchFmr("e", { token: "t", base: "http://x", fetch: down }),
    ).rejects.toBeInstanceOf(HudError);
  });
});
