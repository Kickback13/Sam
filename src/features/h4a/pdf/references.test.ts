import { describe, expect, it } from "vitest";

import { referenceRows } from "./references";

describe("PDF area and market references", () => {
  it("prints each figure with its source and date, skipping what's missing", () => {
    const rows = referenceRows({
      zip: "92104",
      hud: {
        year: "2026",
        areaName: "San Diego",
        smallArea: true,
        rows: [{ zip: "92104", rents: [1900, 2100, 2860, null, null] }],
      },
      area: {
        zip: "92104",
        year: 2024,
        population: 45000,
        medianIncome: 71500,
        medianRent: 1890,
        medianValue: null,
        housingUnits: 21000,
        renterShare: 0.75,
        vacancyRate: null,
      },
      rates: [
        { id: "DGS10", value: 4.12, date: "2026-12-18" },
        { id: "MORTGAGE30US", value: null, date: null },
        { id: "SOFR", value: 3.88, date: "2026-12-18" },
      ],
    });
    expect(rows.map((r) => r.label)).toEqual([
      "HUD fair market rent",
      "Area median gross rent",
      "Area median household income",
      "Area renter-occupied homes",
      "10-year Treasury",
      "SOFR",
    ]);
    expect(rows[0]).toMatchObject({
      value: "Studio $1,900 · 1 bed $2,100 · 2 bed $2,860 · 3 bed - · 4 bed -",
      detail: expect.stringContaining("FY2026 · ZIP 92104"),
    });
    expect(rows[1].detail).toContain("2020-2024 · ZIP 92104");
    expect(rows[4]).toMatchObject({
      value: "4.12%",
      detail: expect.stringContaining("2026-12-18"),
    });
  });

  it("nothing connected → no rows", () => {
    expect(referenceRows({ zip: "92104" })).toEqual([]);
  });
});
