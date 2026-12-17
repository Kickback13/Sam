import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { liveIntegrationStatus } from "@/server/integration-status";

const SID = "AC" + "0".repeat(32);
const twilioEnv = { TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: "tok" };
const resendInbound = {
  INBOUND_EMAIL_DOMAIN: "inbound.example.test",
  RESEND_WEBHOOK_SECRET: "whsec_x",
  RESEND_API_KEY: "re_x",
};

describe("liveIntegrationStatus", () => {
  it("shows Twilio connected when its keys are set, whatever the saved row says", () => {
    const off = liveIntegrationStatus(
      "twilio",
      { status: "not_connected" },
      { smsEnabled: false },
      twilioEnv,
    );
    expect(off.status).toBe("connected");
    expect(off.detail).toMatch(/Texting is off/);
    const on = liveIntegrationStatus("twilio", undefined, { smsEnabled: true }, twilioEnv);
    expect(on.detail).toMatch(/Texting is on/);
  });

  it("keeps Twilio not connected without valid keys", () => {
    expect(liveIntegrationStatus("twilio", undefined, { smsEnabled: true }, {}).status).toBe(
      "not_connected",
    );
    expect(
      liveIntegrationStatus(
        "twilio",
        undefined,
        { smsEnabled: true },
        { TWILIO_ACCOUNT_SID: "nope", TWILIO_AUTH_TOKEN: "x" },
      ).status,
    ).toBe("not_connected");
  });

  it("shows Resend connected for inbound email, and says whether newsletters send", () => {
    const r = liveIntegrationStatus("resend", undefined, { smsEnabled: false }, resendInbound);
    expect(r.status).toBe("connected");
    expect(r.detail).toMatch(/Receiving forwarded/);
    expect(r.detail).toMatch(/Newsletter sending is off/);
    const partial = liveIntegrationStatus(
      "resend",
      undefined,
      { smsEnabled: false },
      { RESEND_API_KEY: "re_x" },
    );
    expect(partial.status).toBe("not_connected");
  });

  it("never sends newsletters from a preview deployment", () => {
    const r = liveIntegrationStatus(
      "resend",
      undefined,
      { smsEnabled: false },
      {
        ...resendInbound,
        OUTREACH_EMAIL: "on",
        VERCEL_ENV: "preview",
      },
    );
    expect(r.detail).toMatch(/Newsletter sending is off/);
  });

  it("keeps saved statuses for services connected through a form (GoHighLevel) and saved errors", () => {
    expect(
      liveIntegrationStatus("gohighlevel", { status: "connected" }, { smsEnabled: false }, {})
        .status,
    ).toBe("connected");
    expect(
      liveIntegrationStatus("twilio", { status: "error" }, { smsEnabled: true }, twilioEnv).status,
    ).toBe("error");
    expect(liveIntegrationStatus("mapbox", undefined, { smsEnabled: false }, {}).status).toBe(
      "not_connected",
    );
  });

  it("shows ElevenLabs connected only with its webhook secret", () => {
    expect(liveIntegrationStatus("elevenlabs", undefined, { smsEnabled: false }, {}).status).toBe(
      "not_connected",
    );
    expect(
      liveIntegrationStatus(
        "elevenlabs",
        undefined,
        { smsEnabled: false },
        { ELEVENLABS_WEBHOOK_SECRET: "s" },
      ).status,
    ).toBe("connected");
  });
});
