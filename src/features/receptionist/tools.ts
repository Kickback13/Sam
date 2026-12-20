/**
 * Receptionist agent tools (ADR-057): small HTTP endpoints the ElevenLabs agent
 * calls mid-call. Pure helpers here; the handler is in server/tools.ts.
 *
 *   RECEPTIONIST_TOOL_SECRET   shared secret the agent sends in the
 *                              X-Receptionist-Tool-Secret header. Unset ⇒ the
 *                              tools answer "not connected" and do nothing.
 */
import { timingSafeEqual } from "node:crypto";

export const TOOL_SECRET_HEADER = "x-receptionist-tool-secret";

export function toolSecret(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.RECEPTIONIST_TOOL_SECRET?.trim() || null;
  return s && s.length >= 24 ? s : null;
}

/** Constant-time check of the header against the configured secret. */
export function toolSecretOk(expected: string | null, got: string | null): boolean {
  if (!expected || !got) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(got.trim());
  return a.length === b.length && timingSafeEqual(a, b);
}

export type ToolLang = "en" | "es";
export const toolLang = (v: unknown): ToolLang => (v === "es" ? "es" : "en");

/** "Tuesday, December 22 at 9:00 AM" / "martes, 22 de diciembre a las 9:00 a. m." */
export function spokenTime(iso: string, timeZone: string, lang: ToolLang = "en"): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat(lang === "es" ? "es-US" : "en-US", {
    timeZone,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(d);
  const time = new Intl.DateTimeFormat(lang === "es" ? "es-US" : "en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(d);
  return lang === "es" ? `${day} a las ${time}` : `${day} at ${time}`;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A "YYYY-MM-DD" the agent passes (or null). */
export function parseDay(v: unknown): string | null {
  return typeof v === "string" && DAY.test(v.trim()) && !Number.isNaN(Date.parse(v.trim()))
    ? v.trim()
    : null;
}

export const TOOL_TEXT = {
  en: {
    notConnected:
      "Booking isn't available on this line. Take a message and say someone will call back to schedule.",
    off: "Booking isn't available for this business. Take a message and say someone will call back to schedule.",
    none: "There are no open times in the next few weeks. Take a message and say someone will call back to schedule.",
    offer: (times: string[]) => `Offer one or two of these times: ${times.join("; ")}.`,
    booked: (when: string, minutes: number, location: string) =>
      `Booked for ${when} (${minutes} minutes, ${location}). Confirm the time with the caller.`,
    taken: "That time was just taken. Check availability again and offer another time.",
    failed: (why: string) => `It couldn't be booked: ${why} Take a message instead.`,
    transferOff:
      "Transfers aren't available on this line. Take a message and say someone will call back.",
    transferClosed:
      "The office is closed right now, so nobody can take the call. Take a message and say someone will call back.",
    transferNoCall:
      "The call couldn't be found to transfer. Take a message and say someone will call back.",
    transferring: (who: string | null) =>
      `Transferring the caller${who ? ` to ${who}` : ""} now. Don't say anything else.`,
    transferFailed:
      "The transfer didn't go through. Apologize, take a message and say someone will call back.",
  },
  es: {
    notConnected:
      "No se pueden agendar citas en esta línea. Tome un mensaje y diga que alguien le llamará para agendar.",
    off: "No se pueden agendar citas para este negocio. Tome un mensaje y diga que alguien le llamará para agendar.",
    none: "No hay horarios disponibles en las próximas semanas. Tome un mensaje y diga que alguien le llamará para agendar.",
    offer: (times: string[]) => `Ofrezca uno o dos de estos horarios: ${times.join("; ")}.`,
    booked: (when: string, minutes: number, location: string) =>
      `Cita agendada para el ${when} (${minutes} minutos, ${location}). Confirme el horario con la persona.`,
    taken:
      "Ese horario se acaba de ocupar. Consulte la disponibilidad otra vez y ofrezca otro horario.",
    failed: (why: string) => `No se pudo agendar: ${why} Tome un mensaje.`,
    transferOff:
      "No se pueden transferir llamadas en esta línea. Tome un mensaje y diga que alguien le llamará.",
    transferClosed:
      "La oficina está cerrada ahora y nadie puede contestar. Tome un mensaje y diga que alguien le llamará.",
    transferNoCall:
      "No se encontró la llamada para transferirla. Tome un mensaje y diga que alguien le llamará.",
    transferring: (who: string | null) =>
      `Transfiriendo la llamada${who ? ` a ${who}` : ""} ahora. No diga nada más.`,
    transferFailed:
      "La transferencia no funcionó. Discúlpese, tome un mensaje y diga que alguien le llamará.",
  },
} as const;
