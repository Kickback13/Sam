import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/types";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";
import { normalizePhone } from "@/lib/normalize";

import {
  parseDay,
  spokenTime,
  TOOL_SECRET_HEADER,
  TOOL_TEXT,
  toolLang,
  toolSecret,
  toolSecretOk,
} from "../tools";

/**
 * Agent tools (ADR-057). The ElevenLabs agent calls these during a call:
 *   POST /api/receptionist/tools/{token}/availability   { from_date?, language? }
 *   POST /api/receptionist/tools/{token}/book           { start, name, phone?, email?, note?, language?, call_id? }
 * Authenticated twice: the workspace's receptionist token in the URL (checked in
 * the database) and RECEPTIONIST_TOOL_SECRET in a header. Answers are short
 * instructions the agent can act on; tool-level problems come back as 200 with
 * ok:false so the agent reads the message instead of failing.
 */
const TOKEN_RE = /^[0-9a-f]{32,128}$/;
const MAX_BODY = 16 * 1024;

export type ToolRpc = (
  fn: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { code?: string; message?: string } | null }>;

function anonRpc(): ToolRpc {
  const client = createSupabaseClient<Database>(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return (fn, args) => (client.rpc as unknown as ToolRpc)(fn, args);
}

const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

type Slots =
  | { status: "off" | "closed" }
  | {
      status: "ok";
      time_zone: string;
      meeting_minutes: number;
      title: string;
      location: string;
      slots: string[];
    };

export async function handleTool(
  request: Request,
  token: string,
  tool: string,
  deps: { rpc?: ToolRpc; env?: Record<string, string | undefined> } = {},
): Promise<Response> {
  if (!TOKEN_RE.test(token) || !["availability", "book"].includes(tool))
    return json(404, { error: "Not found" });
  const secret = toolSecret(deps.env);
  if (!secret) return json(503, { ok: false, message: TOOL_TEXT.en.notConnected });
  if (!toolSecretOk(secret, request.headers.get(TOOL_SECRET_HEADER)))
    return json(401, { error: "Invalid secret" });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { error: "Payload too large" });
  let body: Record<string, unknown> = {};
  try {
    body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return json(400, { error: "Body must be JSON" });
  }
  if (typeof body !== "object" || body === null) body = {};
  const lang = toolLang(body.language);
  const t = TOOL_TEXT[lang];
  const rpc = deps.rpc ?? anonRpc();

  if (tool === "availability") {
    const { data, error } = await rpc("receptionist_ai_slots", {
      p_token: token,
      p_from: parseDay(body.from_date),
    });
    if (error) return json(error.code === "42501" ? 404 : 502, { error: "Couldn't check times" });
    const s = data as Slots;
    if (s.status !== "ok") return json(200, { ok: false, message: t.off });
    if (s.slots.length === 0) return json(200, { ok: false, message: t.none });
    const slots = s.slots.map((start) => ({ start, label: spokenTime(start, s.time_zone, lang) }));
    return json(200, {
      ok: true,
      message: t.offer(slots.map((x) => x.label)),
      meeting_minutes: s.meeting_minutes,
      location: s.location,
      slots,
    });
  }

  // book
  const start = typeof body.start === "string" ? body.start.trim() : "";
  if (!start || Number.isNaN(Date.parse(start)))
    return json(200, {
      ok: false,
      message: t.failed("Pick one of the times from availability first."),
    });
  const phoneRaw = typeof body.phone === "string" ? body.phone : null;
  const { data, error } = await rpc("receptionist_ai_book", {
    p_token: token,
    p_starts_at: new Date(start).toISOString(),
    p_name: typeof body.name === "string" ? body.name.slice(0, 120) : "",
    p_phone: phoneRaw ? (normalizePhone(phoneRaw) ?? phoneRaw.slice(0, 40)) : null,
    p_email: typeof body.email === "string" && body.email.trim() ? body.email.slice(0, 200) : null,
    p_note: typeof body.note === "string" ? body.note.slice(0, 1500) : null,
    p_language: lang,
    p_call_ref: typeof body.call_id === "string" ? body.call_id.slice(0, 200) : null,
  });
  if (error) {
    if (error.code === "42501") return json(404, { error: "Unknown receptionist" });
    if (error.code === "PT409") return json(200, { ok: false, message: t.taken });
    if (error.code === "PT404") return json(200, { ok: false, message: t.off });
    const why = ["22023", "PT429"].includes(error.code ?? "")
      ? `${error.message ?? "invalid details"}.`
      : "something went wrong.";
    return json(200, { ok: false, message: t.failed(why.replace(/\.\.$/, ".")) });
  }
  const b = data as {
    booking_id: string;
    starts_at: string;
    time_zone: string;
    meeting_minutes: number;
    location: string;
  };
  return json(200, {
    ok: true,
    booking_id: b.booking_id,
    message: t.booked(spokenTime(b.starts_at, b.time_zone, lang), b.meeting_minutes, b.location),
  });
}
