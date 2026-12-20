/**
 * Receptionist morning summary (ADR-056): pure helpers, no I/O.
 *
 * Each morning a business gets one text (and, once outbound email is connected,
 * one email) listing yesterday's calls nobody on staff picked up — the AI
 * answered, the caller left a voicemail, or the call was missed.
 */
import { formatPhone } from "@/lib/normalize";

export type DigestCall = {
  id: string;
  started_at: string;
  outcome: "answered_by_ai" | "voicemail" | "missed";
  caller_name: string | null;
  from_number: string | null;
  summary: string | null;
  language: "en" | "es" | null;
  contact_id: string | null;
  task_id: string | null;
  /** Summary + what the caller said, used only to spot urgent calls. */
  urgent_text?: string | null;
};

export type DigestData = {
  workspace_name: string;
  workspace_slug: string;
  time_zone: string;
  calls: DigestCall[];
};

/** "YYYY-MM-DD" of the day before `now` in `timeZone`. */
export function previousDay(now: Date, timeZone = "America/Los_Angeles"): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

// Accent-free; matched against accent-stripped, lower-cased text.
const URGENT =
  /\b(urgent|urgente|emergency|emergencia|asap|right away|immediately|leak(ing)?|flood(ing|ed)?|fuga|inundacion|fire|incendio|gas smell|no (heat|water|power)|sin (agua|luz)|collapsed?|sewage)\b/;

/** A keyword guess, not a judgment: "possibly urgent" in the summary. */
export function looksUrgent(text: string | null | undefined): boolean {
  if (!text) return false;
  const plain = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return URGENT.test(plain);
}

const OUTCOME_LABEL: Record<DigestCall["outcome"], string> = {
  answered_by_ai: "AI answered",
  voicemail: "Voicemail",
  missed: "Missed",
};

function clip(s: string, n: number) {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`;
}

function timeOf(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  })
    .format(new Date(iso))
    .replace(" AM", "a")
    .replace(" PM", "p");
}

function dayLabel(day: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
  }).format(new Date(`${day}T12:00:00Z`));
}

function who(c: DigestCall) {
  const name = c.caller_name?.trim();
  const phone = c.from_number ? formatPhone(c.from_number) : "";
  if (name && phone) return `${name} ${phone}`;
  return name || phone || "Unknown caller";
}

const MAX_SMS_CALLS = 8;

/**
 * The text message. Kept short (each call one line, summaries clipped); the
 * link opens the full list in the app. `test` marks a manual test send.
 */
export function composeDigestSms(
  data: DigestData,
  day: string,
  site: string | null,
  opts: { test?: boolean } = {},
): string {
  const head = `${opts.test ? "[TEST] " : ""}${data.workspace_name} calls ${dayLabel(day)}`;
  const link = site ? `${site}/w/${data.workspace_slug}/receptionist` : null;
  if (data.calls.length === 0)
    return [`${head}: no missed calls. Every call was picked up by staff.`, link]
      .filter(Boolean)
      .join("\n");
  const lines = data.calls.slice(0, MAX_SMS_CALLS).map((c) => {
    const flags = [
      looksUrgent(c.urgent_text ?? c.summary) ? "URGENT?" : null,
      c.language === "es" ? "Spanish" : null,
      c.task_id ? "callback task" : null,
    ].filter(Boolean);
    const summary = c.summary ? ` — ${clip(c.summary, 110)}` : "";
    return `• ${timeOf(c.started_at, data.time_zone)} ${who(c)} (${OUTCOME_LABEL[c.outcome]})${summary}${
      flags.length ? ` [${flags.join(", ")}]` : ""
    }`;
  });
  const more =
    data.calls.length > MAX_SMS_CALLS ? [`+${data.calls.length - MAX_SMS_CALLS} more`] : [];
  const n = data.calls.length;
  return [
    `${head}: ${n} call${n === 1 ? "" : "s"} nobody on staff picked up.`,
    ...lines,
    ...more,
    link,
  ]
    .filter(Boolean)
    .join("\n");
}

function esc(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** The email version: every call, full summaries, links to the contact and tasks. */
export function composeDigestEmail(
  data: DigestData,
  day: string,
  site: string | null,
  opts: { test?: boolean } = {},
): { subject: string; text: string; html: string } {
  const n = data.calls.length;
  const subject = `${opts.test ? "[TEST] " : ""}${data.workspace_name}: ${
    n === 0 ? "no missed calls" : `${n} call${n === 1 ? "" : "s"} to follow up`
  } (${dayLabel(day)})`;
  const base = site ? `${site}/w/${data.workspace_slug}` : null;
  const rows = data.calls.map((c) => {
    const urgent = looksUrgent(c.urgent_text ?? c.summary);
    const contact = base && c.contact_id ? `${base}/people/${c.contact_id}` : null;
    const task = base && c.task_id ? `${base}/tasks?view=all` : null;
    return { c, urgent, contact, task };
  });
  const text = [
    subject,
    "",
    ...(n === 0
      ? ["Every call yesterday was picked up by staff."]
      : rows.flatMap(({ c, urgent, contact, task }) => [
          `${timeOf(c.started_at, data.time_zone)} · ${who(c)} · ${OUTCOME_LABEL[c.outcome]}${
            urgent ? " · POSSIBLY URGENT" : ""
          }${c.language === "es" ? " · Spanish" : ""}`,
          c.summary ? clip(c.summary, 600) : "(no summary)",
          ...(contact ? [`Contact: ${contact}`] : []),
          ...(task ? [`Callback task: ${task}`] : []),
          "",
        ])),
    ...(base ? [`All calls: ${base}/receptionist`] : []),
  ].join("\n");
  const html = `<div style="font-family:system-ui,sans-serif;color:#111;max-width:600px">
<h1 style="font-size:18px">${esc(subject)}</h1>
${
  n === 0
    ? "<p>Every call yesterday was picked up by staff.</p>"
    : `<ul style="padding-left:18px">${rows
        .map(
          ({ c, urgent, contact, task }) =>
            `<li style="margin-bottom:12px"><strong>${esc(timeOf(c.started_at, data.time_zone))} · ${esc(
              who(c),
            )}</strong> · ${OUTCOME_LABEL[c.outcome]}${urgent ? ' · <strong style="color:#B42318">Possibly urgent</strong>' : ""}${
              c.language === "es" ? " · Spanish" : ""
            }<br>${esc(c.summary ? clip(c.summary, 600) : "(no summary)")}${
              contact ? `<br><a href="${esc(contact)}">Open contact</a>` : ""
            }${task ? ` · <a href="${esc(task)}">Callback task</a>` : ""}</li>`,
        )
        .join("")}</ul>`
}
${base ? `<p><a href="${esc(`${base}/receptionist`)}">All calls</a></p>` : ""}
</div>`;
  return { subject, text, html };
}

/** RECEPTIONIST_DIGEST_KEYS: one job key per business, comma-separated. */
export function digestKeys(env: Record<string, string | undefined> = process.env): string[] {
  return (env.RECEPTIONIST_DIGEST_KEYS ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter((k) => /^[0-9a-f]{48}$/.test(k));
}

export type DigestEmailConfig = {
  enabled: boolean;
  apiKey: string | null;
  from: string | null;
  reason: string | null;
};

/** Email is the second channel: on only when Resend and a From address are set. */
export function digestEmailConfig(
  env: Record<string, string | undefined> = process.env,
): DigestEmailConfig {
  const apiKey = env.RESEND_API_KEY?.trim() || null;
  const from = env.RECEPTIONIST_DIGEST_EMAIL_FROM?.trim() || null;
  const reason = !apiKey
    ? "Outbound email isn't connected (RESEND_API_KEY)."
    : !from
      ? "No sender address yet (RECEPTIONIST_DIGEST_EMAIL_FROM)."
      : null;
  return { enabled: reason === null, apiKey, from, reason };
}

/** Previews share the production database: never send from them. */
export function digestSendingAllowed(env: Record<string, string | undefined> = process.env) {
  return !env.VERCEL_ENV || env.VERCEL_ENV === "production";
}
