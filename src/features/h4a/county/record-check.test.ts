import { describe, expect, it } from "vitest";

import { checkVerdict, compareListingWithRecord } from "./record-check";

describe("listing vs. property record", () => {
  it("matches APNs by digits and compares units and year built", () => {
    const rows = compareListingWithRecord(
      { apn: "453-000-11-00", units: 24, year_built: 1985 },
      { apn: "4530001100", units: 24, yearBuilt: 1985 },
    );
    expect(rows.map((r) => r.result)).toEqual(["same", "same", "same"]);
    expect(checkVerdict(rows)).toBe("match");
  });

  it("flags any disagreement as a mismatch", () => {
    const rows = compareListingWithRecord(
      { apn: null, units: 24, year_built: 1985 },
      { apn: "4530001100", units: 20, yearBuilt: 1985 },
    );
    expect(rows.map((r) => r.result)).toEqual(["unknown", "different", "same"]);
    expect(rows[1]).toMatchObject({ listing: "24", record: "20" });
    expect(checkVerdict(rows)).toBe("mismatch");
  });

  it("is inconclusive when nothing can be compared", () => {
    const rows = compareListingWithRecord(
      { apn: null, units: null, year_built: 1990 },
      { apn: null, units: 8, yearBuilt: null },
    );
    expect(checkVerdict(rows)).toBe("inconclusive");
  });
});
