import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  composeDigestEmail,
  composeDigestSms,
  digestEmailConfig,
  digestKeys,
  digestSendingAllowed,
  looksUrgent,
  previousDay,
  type DigestCall,
  type DigestData,
} from "./digest";
import { runDigest, type DigestDeps } from "./server/digest-job";

const call = (over: Partial<DigestCall> = {}): DigestCall => ({
  id: "c1",
  started_at: "2026-12-19T17:14:00Z", // 9:14 AM Pacific
  outcome: "answered_by_ai",
  caller_name: "Dana Test",
  from_number: "+17605550622",
  summary: "Wants a quote for an ADU in Fallbrook.",
  language: "en",
  contact_id: "k1",
  task_id: "t1",
  ...over,
});
const data = (calls: DigestCall[]): DigestData => ({
  workspace_name: "AZH Builders",
  workspace_slug: "azh",
  time_zone: "America/Los_Angeles",
  calls,
});

describe("previousDay", () => {
  it("is yesterday in Pacific time, even after midnight UTC", () => {
    // 7:30 AM Pacific on Dec 20 = 15:30 UTC
    expect(previousDay(new Date("2026-12-20T15:30:00Z"))).toBe("2026-12-19");
    // 5 PM Pacific on Dec 19 = 01:00 UTC Dec 20 → still "yesterday" = Dec 18
    expect(previousDay(new Date("2026-12-20T01:00:00Z"))).toBe("2026-12-18");
    expect(previousDay(new Date("2027-01-01T15:30:00Z"))).toBe("2026-12-31");
  });
});

describe("looksUrgent", () => {
  it("flags emergencies in English and Spanish, not ordinary calls", () => {
    expect(looksUrgent("Water leak under the sink")).toBe(true);
    expect(looksUrgent("Tengo una emergencia, hay una fuga")).toBe(true);
    expect(looksUrgent("Es urgente")).toBe(true);
    expect(looksUrgent("Wants a quote for an ADU")).toBe(false);
    expect(looksUrgent(null)).toBe(false);
  });
});

describe("composeDigestSms", () => {
  it("lists each call on one line with flags and a link", () => {
    const body = composeDigestSms(
      data([
        call(),
        call({
          id: "c2",
          summary: "Roof leak, needs someone today",
          language: "es",
          task_id: null,
        }),
      ]),
      "2026-12-19",
      "https://sams4all.com",
    );
    expect(body).toContain("AZH Builders calls Sat, Dec 19: 2 calls nobody on staff picked up.");
    expect(body).toContain("• 9:14a Dana Test (760) 555-0622 (AI answered) — Wants a quote");
    expect(body).toContain("[callback task]");
    expect(body).toContain("[URGENT?, Spanish]");
    expect(body.endsWith("https://sams4all.com/w/azh/receptionist")).toBe(true);
  });
  it("says so on a day with no missed calls, and marks tests", () => {
    expect(composeDigestSms(data([]), "2026-12-19", null, { test: true })).toBe(
      "[TEST] AZH Builders calls Sat, Dec 19: no missed calls. Every call was picked up by staff.",
    );
  });
  it("keeps long days short", () => {
    const many = Array.from({ length: 11 }, (_, i) => call({ id: `c${i}` }));
    const body = composeDigestSms(data(many), "2026-12-19", null);
    expect(body).toContain("+3 more");
    expect(body.split("\n").filter((l) => l.startsWith("•"))).toHaveLength(8);
  });
});

describe("composeDigestEmail", () => {
  it("escapes caller text and links the contact and tasks", () => {
    const m = composeDigestEmail(
      data([call({ caller_name: "<b>Eve</b>" })]),
      "2026-12-19",
      "https://sams4all.com",
    );
    expect(m.subject).toBe("AZH Builders: 1 call to follow up (Sat, Dec 19)");
    expect(m.html).not.toContain("<b>Eve</b>");
    expect(m.html).toContain("&lt;b&gt;Eve&lt;/b&gt;");
    expect(m.text).toContain("Contact: https://sams4all.com/w/azh/people/k1");
    expect(m.text).toContain("Callback task: https://sams4all.com/w/azh/tasks?view=all");
  });
});

describe("config", () => {
  it("reads only well-formed keys", () => {
    const k = "a".repeat(48);
    expect(digestKeys({ RECEPTIONIST_DIGEST_KEYS: ` ${k}, nope ,${"b".repeat(48)}` })).toEqual([
      k,
      "b".repeat(48),
    ]);
    expect(digestKeys({})).toEqual([]);
  });
  it("email needs Resend and a sender", () => {
    expect(digestEmailConfig({}).enabled).toBe(false);
    expect(digestEmailConfig({ RESEND_API_KEY: "re_x" }).reason).toMatch(/sender/);
    expect(
      digestEmailConfig({ RESEND_API_KEY: "re_x", RECEPTIONIST_DIGEST_EMAIL_FROM: "a@b.co" })
        .enabled,
    ).toBe(true);
  });
  it("never sends from a preview", () => {
    expect(digestSendingAllowed({ VERCEL_ENV: "preview" })).toBe(false);
    expect(digestSendingAllowed({ VERCEL_ENV: "production" })).toBe(true);
    expect(digestSendingAllowed({})).toBe(true);
  });
});

describe("runDigest", () => {
  const SID = `AC${"0".repeat(32)}`;
  const env = {
    TWILIO_ACCOUNT_SID: SID,
    TWILIO_AUTH_TOKEN: "t",
    NEXT_PUBLIC_SITE_URL: "https://x.test",
  };
  const ready = (over: Record<string, unknown> = {}) => ({
    status: "ready",
    ...data([call()]),
    send_when_empty: false,
    sms_recipients: ["+16195550100"],
    email_recipients: [],
    sms_from: null,
    sms_service: `MG${"1".repeat(32)}`,
    ...over,
  });
  function deps(claim: unknown, fetchOk = true) {
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const sent: URLSearchParams[] = [];
    const d: DigestDeps = {
      env,
      rpc: async (fn, args) => {
        calls.push({ fn, args });
        return { data: fn === "receptionist_digest_claim" ? claim : null, error: null };
      },
      fetch: (async (_url: string, init: RequestInit) => {
        sent.push(new URLSearchParams(String(init.body)));
        return new Response(JSON.stringify(fetchOk ? { sid: "SM1" } : { message: "nope" }), {
          status: fetchOk ? 201 : 400,
        });
      }) as unknown as typeof fetch,
    };
    return { d, calls, sent };
  }

  it("texts each recipient through the messaging service and records 'sent'", async () => {
    const { d, calls, sent } = deps(ready());
    const r = await runDigest("k".repeat(48), "2026-12-19", d);
    expect(r).toMatchObject({ status: "sent", calls: 1, delivered: 1 });
    expect(sent[0].get("To")).toBe("+16195550100");
    expect(sent[0].get("MessagingServiceSid")).toBe(`MG${"1".repeat(32)}`);
    expect(calls.at(-1)).toMatchObject({
      fn: "receptionist_digest_finish",
      args: { p_status: "sent", p_call_count: 1, p_error: null },
    });
  });
  it("skips a day with no calls unless told to send 'no missed calls'", async () => {
    const skip = deps(ready({ calls: [] }));
    expect((await runDigest("k", "2026-12-19", skip.d)).status).toBe("skipped");
    expect(skip.sent).toHaveLength(0);
    const send = deps(ready({ calls: [], send_when_empty: true }));
    expect((await runDigest("k", "2026-12-19", send.d)).status).toBe("sent");
    expect(send.sent[0].get("Body")).toContain("no missed calls");
  });
  it("does nothing when off or already sent", async () => {
    for (const status of ["off", "done"]) {
      const x = deps({ status });
      expect((await runDigest("k", "2026-12-19", x.d)).status).toBe(status);
      expect(x.sent).toHaveLength(0);
      expect(x.calls).toHaveLength(1);
    }
  });
  it("records 'failed' with Twilio's reason, hiding most of the number", async () => {
    const { d, calls } = deps(ready(), false);
    const r = await runDigest("k", "2026-12-19", d);
    expect(r.status).toBe("failed");
    expect(String(calls.at(-1)?.args.p_error)).toMatch(/^Text to …0100: Twilio: nope/);
  });
  it("refuses to run on a preview", async () => {
    const { d, calls } = deps(ready());
    d.env = { ...env, VERCEL_ENV: "preview" };
    expect((await runDigest("k", "2026-12-19", d)).status).toBe("off");
    expect(calls).toHaveLength(0);
  });
});
