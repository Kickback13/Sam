import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { sendHotAlert, type HotAlertDeps } from "./server/hot-alert";

const env = {
  VERCEL_ENV: "production",
  NEXT_PUBLIC_SITE_URL: "https://sams4all.com",
  TWILIO_ACCOUNT_SID: `AC${"0".repeat(32)}`,
  TWILIO_AUTH_TOKEN: "test-token",
  TWILIO_API_BASE: "https://twilio.test",
};
const ready = {
  status: "ready",
  workspace_name: "Housing4All",
  workspace_slug: "housing4all",
  recipients: ["+15593490869", "+15595550100"],
  sms_from: "+19412190121",
  sms_service: null,
  caller_name: "Uma Urgent",
  from_number: "+16195550401",
  summary: "Water flooding the unit",
  route_name: null,
  deal_id: null,
};

function deps(claim: unknown, ok = (to: string) => to !== "+15595550100") {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const sent: string[] = [];
  const d: HotAlertDeps = {
    env,
    rpc: async (fn, args) => {
      calls.push({ fn, args });
      return { data: fn === "receptionist_hot_alert_claim" ? claim : null, error: null };
    },
    fetch: (async (_url: string, init: RequestInit) => {
      const to = new URLSearchParams(String(init.body)).get("To") ?? "";
      sent.push(to);
      return ok(to)
        ? new Response(JSON.stringify({ sid: "SM1", status: "queued" }), { status: 201 })
        : new Response(JSON.stringify({ message: "Invalid number" }), { status: 400 });
    }) as typeof fetch,
  };
  return { d, calls, sent };
}

describe("sendHotAlert", () => {
  it("texts only the numbers the database returns and records the result", async () => {
    const { d, calls, sent } = deps(ready);
    const out = await sendHotAlert("tok", "call-1", "urgent", d);
    expect(sent).toEqual(["+15593490869", "+15595550100"]);
    expect(out).toMatchObject({ status: "sent", delivered: 1 });
    expect(calls.map((c) => c.fn)).toEqual([
      "receptionist_hot_alert_claim",
      "receptionist_hot_alert_finish",
    ]);
    expect(calls[1].args).toMatchObject({ p_call_id: "call-1", p_delivered: 1 });
    expect(String(calls[1].args.p_error)).toContain("…0100");
  });
  it("records a failure when no text went out", async () => {
    const { d, calls } = deps(ready, () => false);
    expect(await sendHotAlert("tok", "call-1", "seller", d)).toMatchObject({
      status: "failed",
      delivered: 0,
    });
    expect(calls[1].args).toMatchObject({ p_delivered: 0 });
  });
  it("sends nothing when the business has it off, or already sent", async () => {
    for (const status of ["off", "done", "no_recipients", "limited"]) {
      const { d, sent, calls } = deps({ status });
      expect(await sendHotAlert("tok", "call-1", "urgent", d)).toEqual({ status });
      expect(sent).toEqual([]);
      expect(calls).toHaveLength(1);
    }
  });
  it("never sends from a preview, or without Twilio", async () => {
    const preview = deps(ready);
    preview.d.env = { ...env, VERCEL_ENV: "preview" };
    expect(await sendHotAlert("tok", "c", "urgent", preview.d)).toEqual({ status: "preview" });
    expect(preview.calls).toHaveLength(0);
    const off = deps(ready);
    off.d.env = { ...env, TWILIO_AUTH_TOKEN: "" };
    expect(await sendHotAlert("tok", "c", "urgent", off.d)).toEqual({ status: "not_connected" });
    expect(off.calls).toHaveLength(0);
  });
});
