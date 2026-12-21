import { createServer, type Server } from "node:http";

/**
 * Local stand-in for HUD USER's Fair Market Rent API (ADR-070). The app is pointed here through
 * HUD_API_BASE in playwright.config.ts, so tests never call huduser.gov.
 */
export const HUD_MOCK_PORT = Number(process.env.E2E_HUD_MOCK_PORT ?? 3195);
export const HUD_TOKEN = "hud-e2e-token-0123456789abcdef";

export function startHudMock(): Promise<{ server: Server; requests: string[] }> {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.url ?? "");
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${HUD_TOKEN}`) return json(401, { error: "auth" });
    if (req.url?.startsWith("/fmr/data/0607399999"))
      return json(200, {
        data: {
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
            },
          ],
        },
      });
    return json(404, { error: "not found" });
  });
  return new Promise((resolve) =>
    server.listen(HUD_MOCK_PORT, "127.0.0.1", () => resolve({ server, requests })),
  );
}
