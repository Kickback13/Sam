import { describe, expect, it } from "vitest";

import type { GeocodeMatch } from "./census";
import { censusPatch } from "./patch";

const m: GeocodeMatch = {
  lat: 32.75,
  lng: -117.12,
  matchedAddress: "1 MAIN ST, SAN DIEGO, CA, 92104",
  zip: "92104",
  county: "San Diego",
  countyGeoid: "06073",
};
const src = (source: string) => ({ source, label: source, fetched_at: "2026-12-01T00:00:00Z" });

describe("censusPatch", () => {
  it("fills blank coordinates, ZIP and county", () => {
    expect(
      censusPatch({ zip: null, county: null, lat: null, lng: null, field_sources: {} }, m),
    ).toEqual({ lat: 32.75, lng: -117.12, zip: "92104", county: "San Diego" });
  });

  it("never overwrites coordinates from another source", () => {
    const p = {
      zip: "92104",
      county: "San Diego",
      lat: "32.1",
      lng: "-117.1",
      field_sources: { lat: src("data_api"), lng: src("data_api") },
    };
    expect(censusPatch(p, m)).toEqual({});
  });

  it("refreshes coordinates that came from the Census before", () => {
    const p = {
      zip: "92104",
      county: "San Diego",
      lat: 32.1,
      lng: -117.1,
      field_sources: { lat: src("census"), lng: src("census") },
    };
    expect(censusPatch(p, m)).toEqual({ lat: 32.75, lng: -117.12 });
  });

  it("keeps an entered ZIP and county", () => {
    const p = { zip: "92103", county: "SD", lat: null, lng: null, field_sources: {} };
    expect(censusPatch(p, m)).toEqual({ lat: 32.75, lng: -117.12 });
  });
});
