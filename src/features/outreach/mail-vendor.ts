/**
 * Direct mail vendor (Lob) for printed letters (ADR-071). Switched off unless LOB_API_KEY is set.
 *
 * - A Lob **test** key (`test_…`) is free: Lob renders a PDF proof and nothing is printed,
 *   mailed or charged. That's the only mode the app uses today (one proof at a time).
 * - A **live** key (`live_…`) is refused unless H4A_DIRECT_MAIL_LIVE=on, which waits on Sam
 *   choosing a vendor and approving the per-piece cost (WAITING-ON-SAM W18).
 */
import type { LetterContact } from "./letters";

export const LOB_API_BASE = "https://api.lob.com/v1";

export type MailVendorMode = "off" | "test" | "live" | "live_blocked";

export type MailVendorConfig = { mode: MailVendorMode; key: string | null; base: string };

type Env = Record<string, string | undefined>;

export function mailVendorConfig(env: Env = process.env): MailVendorConfig {
  const key = env.LOB_API_KEY?.trim() || null;
  const base = (env.LOB_API_BASE?.trim() || LOB_API_BASE).replace(/\/+$/, "");
  if (!key || key.length < 12) return { mode: "off", key: null, base };
  if (key.startsWith("test_")) return { mode: "test", key, base };
  if (key.startsWith("live_"))
    return env.H4A_DIRECT_MAIL_LIVE === "on"
      ? { mode: "live", key, base }
      : { mode: "live_blocked", key: null, base };
  return { mode: "off", key: null, base };
}

export type LobAddress = {
  name: string;
  company?: string;
  address_line1: string;
  address_city: string;
  address_state: string;
  address_zip: string;
  address_country: "US";
};

const STATE = /^[A-Za-z]{2}$/;
const ZIP = /^\d{5}(-\d{4})?$/;

/** A contact's mailing address in Lob's shape, or null when city, state or ZIP is missing. */
export function lobRecipient(c: LetterContact): LobAddress | null {
  const street = c.address?.trim();
  const city = c.city?.trim();
  const state = c.state?.trim();
  const zip = c.zip?.trim();
  if (!street || !city || !state || !zip || !STATE.test(state) || !ZIP.test(zip)) return null;
  const company = c.company?.trim();
  return {
    name: c.name.trim().slice(0, 40),
    ...(company && company !== c.name.trim() ? { company: company.slice(0, 40) } : {}),
    address_line1: street.slice(0, 64),
    address_city: city,
    address_state: state.toUpperCase(),
    address_zip: zip,
    address_country: "US",
  };
}

/**
 * The return address from Outreach settings ("3683 University Ave, San Diego, CA 92104", or the
 * same on separate lines) in Lob's shape, or null when it can't be read.
 */
export function lobSender(name: string | null, address: string | null): LobAddress | null {
  const flat = address
    ?.split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join(", ");
  const m = flat?.match(/^(.+?),\s*([^,]+?),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  if (!m) return null;
  return {
    name: (name?.trim() || "Sender").slice(0, 40),
    address_line1: m[1].trim().slice(0, 64),
    address_city: m[2].trim(),
    address_state: m[3].toUpperCase(),
    address_zip: m[4],
    address_country: "US",
  };
}

export type LobLetterRequest = {
  description: string;
  to: LobAddress;
  from: LobAddress;
  file: string;
  color: false;
  use_type: "marketing";
  address_placement: "insert_blank_page";
};

/** Lob prints the addresses on an added blank first page, so any letter design works. */
export function lobLetterRequest(
  description: string,
  to: LobAddress,
  from: LobAddress,
  html: string,
): LobLetterRequest {
  return {
    description: description.slice(0, 255),
    to,
    from,
    file: html,
    color: false,
    use_type: "marketing",
    address_placement: "insert_blank_page",
  };
}

export class MailVendorError extends Error {}

export type LobLetter = { id: string; url: string | null; expectedDelivery: string | null };

export async function createLobLetter(
  cfg: MailVendorConfig,
  req: LobLetterRequest,
  doFetch: typeof fetch = fetch,
): Promise<LobLetter> {
  if (!cfg.key || (cfg.mode !== "test" && cfg.mode !== "live"))
    throw new MailVendorError("The mailing service isn't connected.");
  let res: Response;
  try {
    res = await doFetch(`${cfg.base}/letters`, {
      method: "POST",
      headers: {
        authorization: `Basic ${Buffer.from(`${cfg.key}:`).toString("base64")}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(req),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch {
    throw new MailVendorError("Couldn't reach Lob. Try again in a minute.");
  }
  const body = (await res.json().catch(() => null)) as {
    id?: unknown;
    url?: unknown;
    expected_delivery_date?: unknown;
    error?: { message?: unknown };
  } | null;
  if (res.status === 401 || res.status === 403)
    throw new MailVendorError("Lob refused the API key. Check LOB_API_KEY.");
  if (!res.ok || typeof body?.id !== "string") {
    const msg =
      typeof body?.error?.message === "string" ? body.error.message : `HTTP ${res.status}`;
    throw new MailVendorError(`Lob couldn't make the letter: ${msg.slice(0, 200)}`);
  }
  return {
    id: body.id,
    url: typeof body.url === "string" ? body.url : null,
    expectedDelivery:
      typeof body.expected_delivery_date === "string" ? body.expected_delivery_date : null,
  };
}
