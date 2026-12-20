import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { handleTool, type ToolRpc } from "./server/tools";
import { parseDay, spokenTime, toolSecret, toolSecretOk } from "./tools";

const SECRET = "s".repeat(32);
const TOKEN = "a".repeat(48);
const env = { RECEPTIONIST_TOOL_SECRET: SECRET };

function req(body: unknown, secret: string | null = SECRET) {
  return new Request("https://x.test/api/receptionist/tools/t/availability", {
    method: "POST",
    headers: secret ? { "x-receptionist-tool-secret": secret } : {},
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
const OK_SLOTS = {
  status: "ok",
  time_zone: "America/Los_Angeles",
  meeting_minutes: 30,
  title: "Book a call",
  location: "Phone call",
  slots: ["2026-12-22T17:00:00Z", "2026-12-22T17:30:00Z"],
};

describe("helpers", () => {
  it("needs a long enough secret and compares it exactly", () => {
    expect(toolSecret({})).toBeNull();
    expect(toolSecret({ RECEPTIONIST_TOOL_SECRET: "short" })).toBeNull();
    expect(toolSecret(env)).toBe(SECRET);
    expect(toolSecretOk(SECRET, SECRET)).toBe(true);
    expect(toolSecretOk(SECRET, `${SECRET}x`)).toBe(false);
    expect(toolSecretOk(SECRET, null)).toBe(false);
    expect(toolSecretOk(null, SECRET)).toBe(false);
  });
  it("says times the way a person would, in English or Spanish", () => {
    expect(spokenTime("2026-12-22T17:00:00Z", "America/Los_Angeles")).toBe(
      "Tuesday, December 22 at 9:00 AM",
    );
    expect(spokenTime("2026-12-22T17:00:00Z", "America/Los_Angeles", "es")).toMatch(
      /^martes, 22 de diciembre a las 9:00/,
    );
  });
  it("accepts only real dates", () => {
    expect(parseDay("2026-12-22")).toBe("2026-12-22");
    expect(parseDay("tomorrow")).toBeNull();
    expect(parseDay(5)).toBeNull();
  });
});

describe("handleTool", () => {
  it("is 'not connected' without the secret, and refuses a wrong one", async () => {
    const f = fake({});
    expect((await handleTool(req({}), TOKEN, "availability", { rpc: f.rpc, env: {} })).status).toBe(
      503,
    );
    expect(
      (await handleTool(req({}, "nope"), TOKEN, "availability", { rpc: f.rpc, env })).status,
    ).toBe(401);
    expect((await handleTool(req({}), "bad", "availability", { rpc: f.rpc, env })).status).toBe(
      404,
    );
    expect((await handleTool(req({}), TOKEN, "delete", { rpc: f.rpc, env })).status).toBe(404);
    expect(f.calls).toHaveLength(0);
  });

  it("offers open times with spoken labels", async () => {
    const f = fake({ receptionist_ai_slots: { data: OK_SLOTS } });
    const res = await handleTool(req({ from_date: "2026-12-22" }), TOKEN, "availability", {
      rpc: f.rpc,
      env,
    });
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.slots[0]).toEqual({
      start: "2026-12-22T17:00:00Z",
      label: "Tuesday, December 22 at 9:00 AM",
    });
    expect(body.message).toContain("Offer one or two of these times");
    expect(f.calls[0].args).toEqual({ p_token: TOKEN, p_from: "2026-12-22" });
  });

  it("tells the agent to take a message when booking is off or full", async () => {
    for (const data of [{ status: "off" }, { status: "closed" }, { ...OK_SLOTS, slots: [] }]) {
      const f = fake({ receptionist_ai_slots: { data } });
      const body = await (
        await handleTool(req({}), TOKEN, "availability", { rpc: f.rpc, env })
      ).json();
      expect(body.ok).toBe(false);
      expect(body.message).toMatch(/Take a message/);
    }
  });

  it("books and confirms in the caller's language", async () => {
    const f = fake({
      receptionist_ai_book: {
        data: {
          booking_id: "b1",
          starts_at: "2026-12-22T17:00:00Z",
          time_zone: "America/Los_Angeles",
          meeting_minutes: 30,
          location: "Phone call",
        },
      },
    });
    const res = await handleTool(
      req({
        start: "2026-12-22T17:00:00Z",
        name: "Ana",
        phone: "(760) 555-0622",
        language: "es",
        call_id: "CA1",
      }),
      TOKEN,
      "book",
      { rpc: f.rpc, env },
    );
    const body = await res.json();
    expect(body).toMatchObject({ ok: true, booking_id: "b1" });
    expect(body.message).toMatch(/^Cita agendada para el martes/);
    expect(f.calls[0].args).toMatchObject({
      p_phone: "+17605550622",
      p_language: "es",
      p_call_ref: "CA1",
      p_starts_at: "2026-12-22T17:00:00.000Z",
    });
  });

  it("turns database refusals into something the agent can say", async () => {
    const cases: [{ code?: string; message?: string }, RegExp][] = [
      [{ code: "PT409", message: "taken" }, /just taken/],
      [{ code: "PT404", message: "off" }, /isn't available/],
      [
        { code: "22023", message: "Enter a valid US phone number" },
        /Enter a valid US phone number\./,
      ],
      [{ code: "XX000", message: "secret internals" }, /something went wrong/],
    ];
    for (const [error, want] of cases) {
      const f = fake({ receptionist_ai_book: { error } });
      const body = await (
        await handleTool(req({ start: "2026-12-22T17:00:00Z", name: "Ana" }), TOKEN, "book", {
          rpc: f.rpc,
          env,
        })
      ).json();
      expect(body.ok).toBe(false);
      expect(body.message).toMatch(want);
      expect(body.message).not.toContain("secret internals");
    }
    const none = fake({});
    const body = await (
      await handleTool(req({ name: "Ana" }), TOKEN, "book", { rpc: none.rpc, env })
    ).json();
    expect(body.message).toMatch(/availability first/);
    expect(none.calls).toHaveLength(0);
  });
});
