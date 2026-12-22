import { createServer, type Server } from "node:http";

/**
 * Local stand-in for FRED. The app is pointed here through FRED_API_BASE in
 * playwright.config.ts, so tests never call the St. Louis Fed.
 */
export const FRED_MOCK_PORT = Number(process.env.E2E_FRED_MOCK_PORT ?? 3192);

const VALUES: Record<string, { date: string; value: string }[]> = {
  DGS10: [
    { date: "2026-12-21", value: "." },
    { date: "2026-12-18", value: "4.12" },
  ],
  MORTGAGE30US: [{ date: "2026-12-17", value: "6.05" }],
  SOFR: [{ date: "2026-12-18", value: "3.88" }],
};

export type FredMock = { server: Server; requests: string[] };

export function startFredMock(): Promise<FredMock> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${FRED_MOCK_PORT}`);
    const id = url.searchParams.get("series_id") ?? "";
    requests.push(id);
    if (url.pathname !== "/series/observations" || !VALUES[id]) {
      res.writeHead(400, { "content-type": "application/json" }).end("{}");
      return;
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ observations: VALUES[id] }));
  });
  return new Promise((resolve) =>
    server.listen(FRED_MOCK_PORT, "127.0.0.1", () => resolve({ server, requests })),
  );
}
