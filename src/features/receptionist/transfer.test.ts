import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { handleTool, type ToolRpc } from "./server/tools";
import { transferMissedTwiml, transferTwiml, updateTwilioCall } from "./twilio";

const SECRET = "s".repeat(32);
const TOKEN = "a".repeat(48);
const SID = `AC${"0".repeat(32)}`;
const CALL = `CA${"1".repeat(32)}`;
const env = {
  RECEPTIONIST_TOOL_SECRET: SECRET,
  TWILIO_ACCOUNT_SID: SID,
  TWILIO_AUTH_TOKEN: "tok",
  TWILIO_API_BASE: "https://twilio.test",
};
// Tuesday 2026-12-22, 10:00 AM Pacific.
const OPEN_NOW = new Date("2026-12-22T18:00:00Z");
const NIGHT = new Date("2026-12-23T06:00:00Z");
const HOURS = { tue: [["09:00", "17:00"]], wed: [["09:00", "17:00"]] };

function req(body: unknown) {
  return new Request("https://sams4all.test/api/receptionist/tools/t/transfer", {
    method: "POST",
    headers: { "x-receptionist-tool-secret": SECRET },
    body: JSON.stringify(body),
  });
}
function fake(
  map: Record<string, { data?: unknown; error?: { code?: string; message?: string } }>,
) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const rpc: ToolRpc = async (fn, args) => {
    calls.push({ fn, args });
    const r = map[fn] ?? {};
    return { data: r.data ?? null, error: r.error ?? null };
  };
  return { rpc, calls };
}
const START_OK = {
  status: "ok",
  call_sid: CALL,
  to: "+16195550100",
  line: "+19153360730",
  department: null,
  time_zone: "America/Los_Angeles",
  hours: HOURS,
};
function twilioFetch(status = 201) {
  const seen: { url: string; body: string }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    seen.push({ url, body: String(init.body) });
    return new Response("{}", { status });
  }) as unknown as typeof fetch;
  return { f, seen };
}

describe("transfer TwiML", () => {
  it("says a line, then rings the person with a result link", () => {
    const x = transferTwiml("+16195550100", "https://a.test/after?lang=en", "+19153360730");
    expect(x).toContain("One moment while I connect you.");
    expect(x).toContain('<Dial timeout="20" action="https://a.test/after?lang=en"');
    expect(x).toContain('callerId="+19153360730"');
    expect(x).toContain("<Number>+16195550100</Number>");
    expect(transferTwiml("+16195550100", "https://a.test/x", null, "es")).toContain(
      'language="es-MX"',
    );
  });
  it("tells the caller someone will call back when nobody picks up", () => {
    expect(transferMissedTwiml()).toMatch(/call you back soon.*<Hangup\/>/);
    expect(transferMissedTwiml("es")).toMatch(/le llamaremos pronto/);
  });
  it("updates only a real call SID, once, with the TwiML", async () => {
    const cfg = { connected: true, accountSid: SID, authToken: "t", baseUrl: "https://tw.test" };
    const { f, seen } = twilioFetch();
    await updateTwilioCall(cfg, CALL, "<Response/>", f);
    expect(seen[0].url).toBe(`https://tw.test/2010-04-01/Accounts/${SID}/Calls/${CALL}.json`);
    expect(new URLSearchParams(seen[0].body).get("Twiml")).toBe("<Response/>");
    await expect(updateTwilioCall(cfg, "nope", "<Response/>", f)).rejects.toThrow(/Not a Twilio/);
    await expect(updateTwilioCall(cfg, CALL, "<Response/>", twilioFetch(400).f)).rejects.toThrow(
      /refused/,
    );
  });
});

describe("transfer tool", () => {
  it("transfers during business hours and records it", async () => {
    const f = fake({ receptionist_ai_transfer_start: { data: START_OK } });
    const tw = twilioFetch();
    const res = await handleTool(
      req({ caller: "(559) 349-0869", call_id: "CAleg", language: "es" }),
      TOKEN,
      "transfer",
      { rpc: f.rpc, env, fetch: tw.f, now: OPEN_NOW },
    );
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.message).toMatch(/Transfiriendo/);
    expect(f.calls[0].args).toMatchObject({ p_caller: "+15593490869", p_call_ref: "CAleg" });
    expect(f.calls[1]).toMatchObject({
      fn: "receptionist_transfer_update",
      args: { p_status: "calling", p_call_sid: CALL, p_to: "+16195550100" },
    });
    const twiml = new URLSearchParams(tw.seen[0].body).get("Twiml")!;
    expect(twiml).toContain("<Number>+16195550100</Number>");
    expect(twiml).toContain(
      `https://sams4all.test/api/receptionist/twilio/${TOKEN}/after-transfer?lang=es`,
    );
  });

  it("doesn't transfer after hours, when off, or with no live call", async () => {
    const cases: [unknown, Date, RegExp][] = [
      [START_OK, NIGHT, /closed/],
      [{ status: "off" }, OPEN_NOW, /aren't available/],
      [{ status: "no_number" }, OPEN_NOW, /aren't available/],
      [{ status: "no_call" }, OPEN_NOW, /couldn't be found/],
    ];
    for (const [data, now, want] of cases) {
      const f = fake({ receptionist_ai_transfer_start: { data } });
      const tw = twilioFetch();
      const body = await (
        await handleTool(req({ caller: "+15593490869" }), TOKEN, "transfer", {
          rpc: f.rpc,
          env,
          fetch: tw.f,
          now,
        })
      ).json();
      expect(body.ok).toBe(false);
      expect(body.message).toMatch(want);
      expect(tw.seen).toHaveLength(0);
    }
  });

  it("is off without Twilio, and never rings twice", async () => {
    const off = fake({});
    const noTwilio = { RECEPTIONIST_TOOL_SECRET: SECRET };
    const b1 = await (
      await handleTool(req({}), TOKEN, "transfer", { rpc: off.rpc, env: noTwilio })
    ).json();
    expect(b1.message).toMatch(/aren't available/);
    expect(off.calls).toHaveLength(0);

    const again = fake({
      receptionist_ai_transfer_start: { data: START_OK },
      receptionist_transfer_update: { error: { code: "PT409" } },
    });
    const tw = twilioFetch();
    const b2 = await (
      await handleTool(req({}), TOKEN, "transfer", {
        rpc: again.rpc,
        env,
        fetch: tw.f,
        now: OPEN_NOW,
      })
    ).json();
    expect(b2.ok).toBe(true);
    expect(tw.seen).toHaveLength(0);
  });

  it("marks the transfer failed when Twilio refuses", async () => {
    const f = fake({ receptionist_ai_transfer_start: { data: START_OK } });
    const body = await (
      await handleTool(req({}), TOKEN, "transfer", {
        rpc: f.rpc,
        env,
        fetch: twilioFetch(404).f,
        now: OPEN_NOW,
      })
    ).json();
    expect(body.ok).toBe(false);
    expect(body.message).toMatch(/didn't go through/);
    expect(f.calls.at(-1)).toMatchObject({
      fn: "receptionist_transfer_update",
      args: { p_status: "failed" },
    });
  });
});
