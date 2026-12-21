import { describe, expect, it } from "vitest";

import {
  censusUrl,
  GeocodeError,
  geocodeAddress,
  mapsLink,
  oneLineAddress,
  parseCensusResponse,
} from "./census";

const FOUND = {
  result: {
    addressMatches: [
      {
        matchedAddress: "3683 UNIVERSITY AVE, SAN DIEGO, CA, 92104",
        coordinates: { x: -117.1234567, y: 32.7489012 },
        addressComponents: { zip: "92104", city: "SAN DIEGO", state: "CA" },
        geographies: {
          Counties: [{ GEOID: "06073", NAME: "San Diego County", BASENAME: "San Diego" }],
        },
      },
    ],
  },
};

describe("census geocoder", () => {
  it("builds one line from the address parts", () => {
    expect(
      oneLineAddress({
        address: " 3683 University Ave ",
        city: "San Diego",
        state: "CA",
        zip: "92104",
      }),
    ).toBe("3683 University Ave, San Diego, CA 92104");
    expect(oneLineAddress({ address: "1 Main St", zip: "92104" })).toBe("1 Main St, 92104");
    expect(oneLineAddress({ address: "  " })).toBeNull();
  });

  it("reads coordinates, ZIP and county from the first match", () => {
    expect(parseCensusResponse(FOUND)).toEqual({
      status: "found",
      match: {
        lat: 32.748901,
        lng: -117.123457,
        matchedAddress: "3683 UNIVERSITY AVE, SAN DIEGO, CA, 92104",
        zip: "92104",
        county: "San Diego",
        countyGeoid: "06073",
      },
    });
  });

  it("falls back to NAME without 'County' when BASENAME is missing", () => {
    const body = structuredClone(FOUND);
    body.result.addressMatches[0]!.geographies.Counties = [
      { GEOID: "06059", NAME: "Orange County" } as never,
    ];
    const r = parseCensusResponse(body);
    expect(r.status === "found" && r.match.county).toBe("Orange");
  });

  it("treats no match or bad coordinates as not found", () => {
    expect(parseCensusResponse({ result: { addressMatches: [] } })).toEqual({
      status: "not_found",
    });
    expect(parseCensusResponse(null)).toEqual({ status: "not_found" });
    expect(
      parseCensusResponse({ result: { addressMatches: [{ coordinates: { x: "a", y: 1 } }] } }),
    ).toEqual({ status: "not_found" });
  });

  it("asks the geographies endpoint for counties", () => {
    const u = new URL(censusUrl("https://example.test/geocoder", "1 Main St, San Diego, CA"));
    expect(u.pathname).toBe("/geocoder/geographies/onelineaddress");
    expect(u.searchParams.get("layers")).toBe("Counties");
    expect(u.searchParams.get("benchmark")).toBe("Public_AR_Current");
    expect(u.searchParams.get("address")).toBe("1 Main St, San Diego, CA");
  });

  it("turns network and HTTP failures into a GeocodeError", async () => {
    const down = (() => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    await expect(
      geocodeAddress("1 Main St", { fetch: down, base: "http://x" }),
    ).rejects.toBeInstanceOf(GeocodeError);
    const bad = (() =>
      Promise.resolve(new Response("nope", { status: 502 }))) as unknown as typeof fetch;
    await expect(geocodeAddress("1 Main St", { fetch: bad, base: "http://x" })).rejects.toThrow(
      "502",
    );
    const ok = (() => Promise.resolve(Response.json(FOUND))) as unknown as typeof fetch;
    expect((await geocodeAddress("1 Main St", { fetch: ok, base: "http://x" })).status).toBe(
      "found",
    );
  });

  it("links to Google Maps by coordinates", () => {
    expect(mapsLink(32.7, -117.1)).toBe(
      "https://www.google.com/maps/search/?api=1&query=32.7,-117.1",
    );
  });
});
