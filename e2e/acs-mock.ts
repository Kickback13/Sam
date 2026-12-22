import { createServer, type Server } from "node:http";

/**
 * Local stand-in for the Census ACS API. The app is pointed here through ACS_API_BASE in
 * playwright.config.ts, so tests never call the Census. ZIP 92104 has figures, any other
 * ZIP has none (204, as the Census answers).
 */
export const ACS_MOCK_PORT = Number(process.env.E2E_ACS_MOCK_PORT ?? 3193);

export type AcsMock = { server: Server; requests: string[] };

const HEADER = [
  "B01003_001E",
  "B19013_001E",
  "B25064_001E",
  "B25077_001E",
  "B25003_001E",
  "B25003_003E",
  "B25002_001E",
  "B25002_003E",
  "zip code tabulation area",
];

export function startAcsMock(): Promise<AcsMock> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${ACS_MOCK_PORT}`);
    requests.push(url.pathname + url.search);
    const zip = (url.searchParams.get("for") ?? "").split(":")[1];
    if (!/^\/\d{4}\/acs\/acs5$/.test(url.pathname)) {
      res.writeHead(404).end();
      return;
    }
    if (zip !== "92104") {
      res.writeHead(204).end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify([
        HEADER,
        ["45210", "71500", "1890", "-666666666", "20000", "15000", "21000", "1000", "92104"],
      ]),
    );
  });
  return new Promise((resolve) =>
    server.listen(ACS_MOCK_PORT, "127.0.0.1", () => resolve({ server, requests })),
  );
}
