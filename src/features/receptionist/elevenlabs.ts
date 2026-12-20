/**
 * ElevenLabs Conversational AI post-call webhook: signature check + mapping to
 * a receptionist call. Server-only (node:crypto).
 *
 * Signature header `ElevenLabs-Signature: t=<unix secs>,v0=<hex>` where
 * hex = HMAC-SHA256(webhook secret, "<t>.<raw body>"). Older than 30 minutes → refused.
 * The payload is parsed defensively: only the fields we use are read.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export const ELEVENLABS_TOLERANCE_SECONDS = 30 * 60;

export function elevenLabsSignature(secret: string, timestamp: string, body: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
}

export function verifyElevenLabs(
  secret: string,
  header: string | null,
  body: string,
  now: Date = new Date(),
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
    }),
  );
  const t = parts.t;
  const v0 = parts.v0;
  if (!t || !v0 || !/^\d+$/.test(t)) return false;
  if (Math.abs(now.getTime() / 1000 - Number(t)) > ELEVENLABS_TOLERANCE_SECONDS) return false;
  const want = Buffer.from(elevenLabsSignature(secret, t, body));
  const got = Buffer.from(v0);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** True when the signature matches any of the webhook secrets (one per webhook). */
export function verifyElevenLabsAny(
  secrets: string[],
  header: string | null,
  body: string,
  now: Date = new Date(),
): boolean {
  return secrets.some((secret) => verifyElevenLabs(secret, header, body, now));
}

export type TranscriptTurn = { role: "agent" | "caller"; text: string; at_secs: number | null };

export type ParsedPostCall = {
  provider: "twilio" | "elevenlabs";
  providerCallId: string;
  fromNumber: string | null;
  toNumber: string | null;
  startedAt: string | null;
  durationSecs: number | null;
  transcript: TranscriptTurn[];
  callerText: string;
  /** Everything the AI agent said (to spot a call that switched language). */
  agentText: string;
  summary: string | null;
  callerName: string | null;
  /** When results were sent but no caller-name field was among them: their ids (for a log line). */
  missingCallerNameKeys: string[] | null;
  language: "en" | "es" | null;
};

/** Data-collection ids that hold the caller's name (compared without case, spaces or _ / -). */
const NAME_IDS = [
  "callername",
  "name",
  "fullname",
  "customername",
  "contactname",
  "callerfullname",
];
const norm = (k: string) => k.toLowerCase().replace(/[\s_-]+/g, "");

/**
 * The caller's name from ElevenLabs' data-collection results. Accepts every shape seen:
 * an object keyed by id ({ caller_name: { value } }), a list
 * ([{ data_collection_id: "caller_name", value }]), the `data_collection_results_list`
 * variant, and a value that is a string, a number, or nested ({ value: "…" }).
 */
export function extractCallerName(analysis: Record<string, unknown>): {
  name: string | null;
  keys: string[];
} {
  const entries: [string, unknown][] = [];
  for (const field of ["data_collection_results", "data_collection_results_list"]) {
    const r = analysis[field];
    if (Array.isArray(r)) {
      for (const item of r) {
        if (!item || typeof item !== "object") continue;
        const it = item as Record<string, unknown>;
        const id = str(it.data_collection_id) ?? str(it.id) ?? str(it.name) ?? str(it.key);
        if (id) entries.push([id, it]);
      }
    } else if (r && typeof r === "object") {
      for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
        const own =
          v && typeof v === "object"
            ? str((v as Record<string, unknown>).data_collection_id)
            : null;
        entries.push([own ?? k, v]);
      }
    }
  }
  const valueOf = (v: unknown, depth = 0): string | null => {
    if (typeof v === "string") return str(v);
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    if (v && typeof v === "object" && depth < 3) {
      const o = v as Record<string, unknown>;
      return valueOf(o.value, depth + 1) ?? valueOf(o.result, depth + 1);
    }
    return null;
  };
  const isBlank = (s: string) => /^(none|null|n\/a|unknown|not provided)$/i.test(s);
  for (const want of NAME_IDS) {
    const hit = entries.find(([id]) => norm(id) === want);
    const value = hit ? valueOf(hit[1]) : null;
    if (value && !isBlank(value))
      return { name: value.slice(0, 120), keys: entries.map(([k]) => k) };
  }
  return { name: null, keys: entries.map(([k]) => k) };
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Map a post_call_transcription event; null for other event types or unusable payloads. */
export function parsePostCall(payload: unknown): ParsedPostCall | null {
  const p = payload as { type?: unknown; data?: Record<string, unknown> };
  if (p?.type !== "post_call_transcription" || !p.data || typeof p.data !== "object") return null;
  const d = p.data;
  const conversationId = str(d.conversation_id);
  if (!conversationId) return null;
  const meta = (d.metadata ?? {}) as Record<string, unknown>;
  const phone = (meta.phone_call ?? {}) as Record<string, unknown>;
  const analysis = (d.analysis ?? {}) as Record<string, unknown>;

  const transcript: TranscriptTurn[] = (Array.isArray(d.transcript) ? d.transcript : [])
    .map((t: Record<string, unknown>) => ({
      role: (t?.role === "agent" ? "agent" : "caller") as TranscriptTurn["role"],
      text: (str(t?.message) ?? "").slice(0, 4000),
      at_secs: num(t?.time_in_call_secs),
    }))
    .filter((t) => t.text)
    .slice(0, 500);

  const lang = str(meta.main_language) ?? str((d as Record<string, unknown>).language);
  const start = num(meta.start_time_unix_secs);
  const callSid = str(phone.call_sid);
  const collected = extractCallerName(analysis);

  return {
    // When ElevenLabs answered a Twilio call, key it by the Twilio call SID so both merge.
    provider: callSid ? "twilio" : "elevenlabs",
    providerCallId: callSid ?? conversationId,
    fromNumber: str(phone.external_number),
    toNumber: str(phone.agent_number),
    startedAt: start ? new Date(start * 1000).toISOString() : null,
    durationSecs: num(meta.call_duration_secs),
    transcript,
    callerText: transcript
      .filter((t) => t.role === "caller")
      .map((t) => t.text)
      .join(" "),
    agentText: transcript
      .filter((t) => t.role === "agent")
      .map((t) => t.text)
      .join(" "),
    summary: str(analysis.transcript_summary)?.slice(0, 5000) ?? null,
    callerName: collected.name,
    missingCallerNameKeys: collected.name === null && collected.keys.length ? collected.keys : null,
    language: lang?.startsWith("es") ? "es" : lang?.startsWith("en") ? "en" : null,
  };
}
