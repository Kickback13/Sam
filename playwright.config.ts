import { defineConfig, devices } from "@playwright/test";

/**
 * E2E smoke tests run against a production build of the app wired to the LOCAL
 * Supabase stack (`pnpm db:start`). The local publishable key below is the
 * Supabase CLI's well-known local default — not a secret.
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);
const GHL_MOCK_PORT = Number(process.env.E2E_GHL_MOCK_PORT ?? 3199);
const RENTCAST_MOCK_PORT = Number(process.env.E2E_RENTCAST_MOCK_PORT ?? 3198);
const CENSUS_MOCK_PORT = Number(process.env.E2E_CENSUS_MOCK_PORT ?? 3196);
const TWILIO_MOCK_PORT = Number(process.env.E2E_TWILIO_MOCK_PORT ?? 3197);
const HUD_MOCK_PORT = Number(process.env.E2E_HUD_MOCK_PORT ?? 3195);
const LOB_MOCK_PORT = Number(process.env.E2E_LOB_MOCK_PORT ?? 3194);
const ACS_MOCK_PORT = Number(process.env.E2E_ACS_MOCK_PORT ?? 3193);
const FRED_MOCK_PORT = Number(process.env.E2E_FRED_MOCK_PORT ?? 3192);
const LOCAL_SUPABASE_URL = process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:54321";
const LOCAL_PUBLISHABLE_KEY =
  process.env.E2E_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Use a preinstalled Chromium when the bundled build isn't downloaded (e.g. sandboxed CI/dev boxes).
    launchOptions: process.env.PW_CHROMIUM_PATH
      ? { executablePath: process.env.PW_CHROMIUM_PATH }
      : {},
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1360, height: 900 } },
      testIgnore: /mobile\.spec\.ts/,
    },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
      testMatch: /mobile\.spec\.ts/,
    },
  ],
  webServer: {
    command: `pnpm exec next build && pnpm exec next start -p ${PORT}`,
    url: `http://127.0.0.1:${PORT}/login`,
    timeout: 300_000,
    reuseExistingServer: !process.env.CI,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: LOCAL_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: LOCAL_PUBLISHABLE_KEY,
      ENABLE_TEST_PASSWORD_LOGIN: "true",
      NEXT_TELEMETRY_DISABLED: "1",
      // GoHighLevel import e2e talks to a local mock (e2e/ghl-mock.ts), never to GHL.
      GHL_API_BASE: `http://127.0.0.1:${GHL_MOCK_PORT}`,
      // Property data e2e talks to a local mock (e2e/rentcast-mock.ts), never to RentCast.
      RENTCAST_API_BASE: `http://127.0.0.1:${RENTCAST_MOCK_PORT}/v1`,
      // HUD fair market rents e2e talks to a local mock (e2e/hud-mock.ts); test-only token.
      HUD_API_BASE: `http://127.0.0.1:${HUD_MOCK_PORT}`,
      HUD_API_TOKEN: "hud-e2e-token-0123456789abcdef",
      // Market rates e2e talks to a local mock (e2e/fred-mock.ts); test-only key.
      FRED_API_BASE: `http://127.0.0.1:${FRED_MOCK_PORT}`,
      FRED_API_KEY: "e2efred0123456789abcdef012345678",
      // Neighborhood card e2e talks to a local mock (e2e/acs-mock.ts), never to the Census.
      ACS_API_BASE: `http://127.0.0.1:${ACS_MOCK_PORT}`,
      ACS_YEAR: "2024",
      // Map location e2e talks to a local mock (e2e/census-mock.ts), never to the Census.
      CENSUS_GEOCODER_BASE: `http://127.0.0.1:${CENSUS_MOCK_PORT}/geocoder`,
      // Letters e2e: Lob proofs go to a local mock (e2e/lob-mock.ts) with a test-mode key.
      LOB_API_BASE: `http://127.0.0.1:${LOB_MOCK_PORT}/v1`,
      LOB_API_KEY: "test_e2e0123456789abcdef",
      // AI receptionist e2e: the test signs fake Twilio/ElevenLabs webhooks with these (test-only values).
      TWILIO_AUTH_TOKEN: "e2e-twilio-auth-token",
      // Texting e2e sends to a local mock (e2e/twilio-sms-mock.ts), never to Twilio.
      TWILIO_ACCOUNT_SID: `AC${"e2e0".repeat(8)}`,
      TWILIO_API_BASE: `http://127.0.0.1:${TWILIO_MOCK_PORT}`,
      // Deal alert texts (H3, ADR-059) go to the same local mock; people still have to opt in.
      H4A_ALERT_TEXTS: "on",
      H4A_TEXT_BROADCAST: "on",
      // Two webhooks: Housing4All's, and AZH's own agent's in the second variable (ADR-052, ADR-053).
      ELEVENLABS_WEBHOOK_SECRET: "e2e-elevenlabs-secret",
      ELEVENLABS_WEBHOOK_SECRET_2: "e2e-azh-elevenlabs-secret",
      // The AI agent's booking tools check this header secret (ADR-057; test-only value).
      RECEPTIONIST_TOOL_SECRET: "e2e-receptionist-tool-secret-0123456789",
    },
  },
});
