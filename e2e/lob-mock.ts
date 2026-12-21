import { createServer, type Server } from "node:http";

/**
 * Local stand-in for Lob's letters endpoint (ADR-071). The app is pointed here through
 * LOB_API_BASE in playwright.config.ts with a test-mode key, so tests never call Lob.
 */
export const LOB_MOCK_PORT = Number(process.env.E2E_LOB_MOCK_PORT ?? 3194);
export const LOB_KEY = "test_e2e0123456789abcdef";

export type LobMock = {
  server: Server;
  requests: { auth: string; body: Record<string, unknown> }[];
};

export function startLobMock(): Promise<LobMock> {
  const requests: LobMock["requests"] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c: Buffer) => (raw += c.toString()));
    req.on("end", () => {
      const auth = req.headers.authorization ?? "";
      const json = (status: number, body: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (auth !== `Basic ${Buffer.from(`${LOB_KEY}:`).toString("base64")}`)
        return json(401, { error: { message: "Unauthorized" } });
      if (req.method !== "POST" || req.url !== "/v1/letters")
        return json(404, { error: { message: "Not found" } });
      requests.push({ auth, body: JSON.parse(raw) as Record<string, unknown> });
      return json(200, {
        id: "ltr_e2e0001",
        url: "https://example.com/lob-proof/ltr_e2e0001.pdf",
        expected_delivery_date: "2026-12-30",
      });
    });
  });
  return new Promise((resolve) =>
    server.listen(LOB_MOCK_PORT, "127.0.0.1", () => resolve({ server, requests })),
  );
}
