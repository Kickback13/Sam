import { describe, expect, it } from "vitest";

import { reviewQueue, type WonDeal } from "./review-queue";

const now = new Date("2026-12-21T12:00:00Z");

function deal(
  id: string,
  contactId: string,
  wonAt: string,
  extra: Partial<WonDeal["contact"]> = {},
): WonDeal {
  return {
    dealId: id,
    title: `Deal ${id}`,
    stageName: "Review",
    wonAt,
    contact: {
      id: contactId,
      name: `Person ${contactId}`,
      dnc: false,
      hasEmail: true,
      hasPhone: false,
      ...extra,
    },
  };
}

describe("reviewQueue", () => {
  it("lists won deals newest first", () => {
    const q = reviewQueue(
      [deal("1", "a", "2026-11-01T00:00:00Z"), deal("2", "b", "2026-12-01T00:00:00Z")],
      new Map(),
      now,
    );
    expect(q.toAsk.map((r) => r.dealId)).toEqual(["2", "1"]);
    expect(q.asked).toEqual([]);
  });

  it("keeps one row per person: their latest won deal", () => {
    const q = reviewQueue(
      [deal("1", "a", "2026-10-01T00:00:00Z"), deal("2", "a", "2026-12-01T00:00:00Z")],
      new Map(),
      now,
    );
    expect(q.toAsk).toHaveLength(1);
    expect(q.toAsk[0]?.dealId).toBe("2");
  });

  it("moves people already asked to the asked list", () => {
    const q = reviewQueue(
      [deal("1", "a", "2026-12-01T00:00:00Z"), deal("2", "b", "2026-12-02T00:00:00Z")],
      new Map([["a", "2026-12-10T00:00:00Z"]]),
      now,
    );
    expect(q.toAsk.map((r) => r.contact.id)).toEqual(["b"]);
    expect(q.asked.map((r) => [r.contact.id, r.askedAt])).toEqual([["a", "2026-12-10T00:00:00Z"]]);
  });

  it("skips do-not-contact people and counts them", () => {
    const q = reviewQueue([deal("1", "a", "2026-12-01T00:00:00Z", { dnc: true })], new Map(), now);
    expect(q.toAsk).toEqual([]);
    expect(q.skippedDnc).toBe(1);
  });

  it("leaves out deals won more than a year ago", () => {
    const q = reviewQueue([deal("1", "a", "2025-11-01T00:00:00Z")], new Map(), now);
    expect(q.toAsk).toEqual([]);
  });

  it("flags people with no email and no phone", () => {
    const q = reviewQueue(
      [deal("1", "a", "2026-12-01T00:00:00Z", { hasEmail: false, hasPhone: false })],
      new Map(),
      now,
    );
    expect(q.toAsk[0]?.unreachable).toBe(true);
  });
});
