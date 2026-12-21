import { createServer, type Server } from "node:http";

/**
 * Local stand-in for the US Census geocoder. The app is pointed here through
 * CENSUS_GEOCODER_BASE in playwright.config.ts, so tests never call the Census.
 * "Census Way" addresses match in San Diego County, "Orange Way" in Orange County,
 * anything else has no match.
 */
export const CENSUS_MOCK_PORT = Number(process.env.E2E_CENSUS_MOCK_PORT ?? 3196);

export type CensusMock = { server: Server; requests: string[] };

export function startCensusMock(): Promise<CensusMock> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${CENSUS_MOCK_PORT}`);
    const address = url.searchParams.get("address") ?? "";
    requests.push(address);
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname !== "/geocoder/geographies/onelineaddress") return json(404, {});
    const county = address.includes("Census Way")
      ? { GEOID: "06073", NAME: "San Diego County", BASENAME: "San Diego" }
      : address.includes("Orange Way")
        ? { GEOID: "06059", NAME: "Orange County", BASENAME: "Orange" }
        : null;
    if (!county) return json(200, { result: { addressMatches: [] } });
    return json(200, {
      result: {
        addressMatches: [
          {
            matchedAddress: `${address.toUpperCase()}`,
            coordinates: { x: -117.123456, y: 32.748901 },
            addressComponents: { zip: "92104" },
            geographies: { Counties: [county] },
          },
        ],
      },
    });
  });
  return new Promise((resolve) =>
    server.listen(CENSUS_MOCK_PORT, "127.0.0.1", () => resolve({ server, requests })),
  );
}
