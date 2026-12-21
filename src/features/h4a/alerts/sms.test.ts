import { describe, expect, it, vi } from "vitest";

import type { CreatedAlert, DealStore } from "../pipeline/types";
import { alertTextConfig, composeAlertText, deliverAlertTexts, inQuietHours } from "./sms";

const SID = `AC${"a".repeat(32)}`;
const ON = { H4A_ALERT_TEXTS: "on", TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: "t" };

const alert = (over: Partial<CreatedAlert> = {}): CreatedAlert => ({
  alert_id: "a1",
  listing_id: "l1",
  score: 85,
  threshold: 70,
  address: "3100 Sample Ave",
  city: "San Diego",
  zip: "92104",
  price: "4950000.00",
  units: 24,
  source_label: "LoopNet alert",
  notify_email: null,
  ...over,
});

// 3 PM and 11 PM Pacific on 2026-12-20 (PST = UTC-8)
const DAY = new Date("2026-12-20T23:00:00Z");
const NIGHT = new Date("2026-12-21T07:00:00Z");

function fakeStore(targets: unknown) {
  const logs: unknown[][] = [];
  const store = {
    alertTextTargets: vi.fn(async () => targets),
    logAlertText: vi.fn(async (...args: unknown[]) => {
      logs.push(args);
    }),
  } as unknown as DealStore;
  return { store, logs };
}

const twilioOk = () =>
  vi.fn(
    async () =>
      new Response(JSON.stringify({ sid: "SM1", status: "queued" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      }),
  );

describe("alert text config (behind a flag)", () => {
  it("is off unless the flag and Twilio are set, and never on previews", () => {
    expect(alertTextConfig({}).reason).toMatch(/switched off/);
    expect(alertTextConfig({ H4A_ALERT_TEXTS: "on" }).reason).toMatch(/Twilio/);
    expect(alertTextConfig({ ...ON, VERCEL_ENV: "preview" }).reason).toMatch(/Preview/);
    expect(alertTextConfig(ON)).toMatchObject({ enabled: true, reason: null });
  });
});

describe("quiet hours", () => {
  it("is 9 PM–8 AM Pacific", () => {
    expect(inQuietHours(DAY)).toBe(false);
    expect(inQuietHours(NIGHT)).toBe(true);
    expect(inQuietHours(new Date("2026-12-20T16:00:00Z"))).toBe(false); // 8 AM
    expect(inQuietHours(new Date("2026-12-20T15:59:00Z"))).toBe(true); // 7:59 AM
  });
});

describe("composeAlertText", () => {
  it("describes a single match with a link to it", () => {
    const t = composeAlertText([alert()], "https://sams4all.com/w/h4a/");
    expect(t).toBe(
      "Housing4All: new match 3100 Sample Ave, San Diego ($4,950,000 · 24 units · score 85). https://sams4all.com/w/h4a/deal-finder/l1 Reply STOP to opt out.",
    );
  });

  it("sums up a batch, best first, with a link to Alerts", () => {
    const many = Array.from({ length: 5 }, (_, i) =>
      alert({ alert_id: `a${i}`, listing_id: `l${i}`, address: `${i} Main St`, score: 70 + i }),
    );
    const t = composeAlertText(many, "https://sams4all.com/w/h4a");
    expect(t).toMatch(/^Housing4All: 5 new matches: 4 Main St \(74\), 3 Main St \(73\), 2 Main St/);
    expect(t).toContain("+2 more");
    expect(t).toContain("https://sams4all.com/w/h4a/alerts");
    expect(t).toMatch(/Reply STOP to opt out\.$/);
  });

  it("never runs past two text segments", () => {
    const long = Array.from({ length: 3 }, (_, i) =>
      alert({ alert_id: `a${i}`, address: "X".repeat(150) }),
    );
    expect(composeAlertText(long, null).length).toBeLessThanOrEqual(320);
  });
});

describe("deliverAlertTexts", () => {
  const cfg = alertTextConfig(ON);
  const ok = {
    status: "ok",
    alert_count: 1,
    from: "+16195550100",
    service: null,
    recipients: [
      { user_id: "u1", phone: "+15595550101", quiet_hours: true },
      { user_id: "u2", phone: "+15595550102", quiet_hours: false },
    ],
  };

  it("sends one text per person and logs each", async () => {
    const { store, logs } = fakeStore(ok);
    const fetch = twilioOk();
    const r = await deliverAlertTexts(store, [alert()], cfg, null, { now: DAY, fetch });
    expect(r).toEqual({ sent: 2, skipped: 0, failed: 0 });
    expect(fetch).toHaveBeenCalledTimes(2);
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const body = new URLSearchParams(String(init.body));
    expect(body.get("To")).toBe("+15595550101");
    expect(body.get("From")).toBe("+16195550100");
    expect(logs).toEqual([
      ["u1", 1, "sent", null, "SM1"],
      ["u2", 1, "sent", null, "SM1"],
    ]);
  });

  it("holds back texts in quiet hours for people who asked", async () => {
    const { store, logs } = fakeStore(ok);
    const fetch = twilioOk();
    const r = await deliverAlertTexts(store, [alert()], cfg, null, { now: NIGHT, fetch });
    expect(r).toEqual({ sent: 1, skipped: 1, failed: 0 });
    expect(logs[0]).toEqual(["u1", 1, "skipped", expect.stringMatching(/Quiet hours/), null]);
  });

  it("logs a failed send and keeps going", async () => {
    const { store, logs } = fakeStore(ok);
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "bad number" }), { status: 400 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ sid: "SM2" }), { status: 201 }));
    const r = await deliverAlertTexts(store, [alert()], cfg, null, { now: DAY, fetch });
    expect(r).toEqual({ sent: 1, skipped: 0, failed: 1 });
    expect(logs[0][2]).toBe("failed");
    expect(logs[1]).toEqual(["u2", 1, "sent", null, "SM2"]);
  });

  it("does nothing when off, with no alerts, no sender, or no store support", async () => {
    const fetch = twilioOk();
    const off = alertTextConfig({});
    const a = fakeStore(ok);
    expect(await deliverAlertTexts(a.store, [alert()], off, null, { fetch })).toEqual({
      sent: 0,
      skipped: 0,
      failed: 0,
    });
    expect(a.store.alertTextTargets).not.toHaveBeenCalled();
    await deliverAlertTexts(a.store, [], cfg, null, { fetch });
    const b = fakeStore({ status: "no_sender", recipients: [] });
    await deliverAlertTexts(b.store, [alert()], cfg, null, { fetch });
    await deliverAlertTexts({} as DealStore, [alert()], cfg, null, { fetch });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("never throws, even if the log or lookup fails", async () => {
    const store = {
      alertTextTargets: vi.fn(async () => {
        throw new Error("db down");
      }),
      logAlertText: vi.fn(),
    } as unknown as DealStore;
    await expect(deliverAlertTexts(store, [alert()], cfg, null)).resolves.toEqual({
      sent: 0,
      skipped: 0,
      failed: 0,
    });
    const s2 = {
      alertTextTargets: vi.fn(async () => ok),
      logAlertText: vi.fn(async () => {
        throw new Error("log failed");
      }),
    } as unknown as DealStore;
    await expect(
      deliverAlertTexts(s2, [alert()], cfg, null, { now: DAY, fetch: twilioOk() }),
    ).resolves.toMatchObject({ sent: 2 });
  });
});
