/**
 * Deal alerts by text (H3, ADR-059). Each person opts in for themselves on the
 * Alerts page with their own mobile number. Sending needs all of:
 *   H4A_ALERT_TEXTS=on · Twilio (TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN) ·
 *   a sender in Settings → Texting · not a Vercel preview (previews share the
 *   production database).
 * One text per person per batch: a single match is described, several are summed up.
 */
import { formatCurrency } from "@/lib/format";
import {
  sendTwilioSms,
  smsProviderConfig,
  type SmsProviderConfig,
} from "@/features/outreach/sms-provider";

import type { CreatedAlert, DealStore } from "../pipeline/types";

export type AlertTextConfig = {
  enabled: boolean;
  twilio: SmsProviderConfig;
  /** Why it's off, for the UI. */
  reason: string | null;
};

export function alertTextConfig(
  env: Record<string, string | undefined> = process.env,
): AlertTextConfig {
  const twilio = smsProviderConfig(env);
  const reason =
    env.H4A_ALERT_TEXTS?.trim().toLowerCase() !== "on"
      ? "Alert texts are switched off (H4A_ALERT_TEXTS is not on)."
      : !twilio.connected
        ? "Twilio isn't connected."
        : env.VERCEL_ENV === "preview"
          ? "Preview builds never send texts."
          : null;
  return { enabled: reason === null, twilio, reason };
}

/** 9 PM–8 AM in the business's time zone. */
export function inQuietHours(now: Date, timeZone = "America/Los_Angeles"): boolean {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hourCycle: "h23" }).format(now),
  );
  return hour >= 21 || hour < 8;
}

const MAX_LEN = 320; // two SMS segments at most

export function composeAlertText(alerts: CreatedAlert[], workspaceUrl: string | null): string {
  const base = workspaceUrl?.replace(/\/$/, "") ?? null;
  const top = [...alerts].sort((a, b) => b.score - a.score);
  const one = top[0];
  let body: string;
  if (alerts.length === 1) {
    const facts = [
      one.price !== null && one.price !== "" ? formatCurrency(Number(one.price)) : null,
      one.units ? `${one.units} units` : null,
      `score ${one.score}`,
    ]
      .filter(Boolean)
      .join(" · ");
    const place = [one.address, one.city].filter(Boolean).join(", ");
    body = `Housing4All: new match ${place} (${facts}).${base ? ` ${base}/deal-finder/${one.listing_id}` : ""}`;
  } else {
    const names = top
      .slice(0, 3)
      .map((a) => `${a.address} (${a.score})`)
      .join(", ");
    const more = alerts.length > 3 ? ` +${alerts.length - 3} more` : "";
    body = `Housing4All: ${alerts.length} new matches: ${names}${more}.${base ? ` ${base}/alerts` : ""}`;
  }
  body += " Reply STOP to opt out.";
  return body.length > MAX_LEN ? `${body.slice(0, MAX_LEN - 1)}…` : body;
}

type Targets =
  | { status: "none" | "no_sender"; recipients: [] }
  | {
      status: "ok";
      alert_count: number;
      from: string | null;
      service: string | null;
      recipients: { user_id: string; phone: string; quiet_hours: boolean }[];
    };

/**
 * Text everyone who opted in about this batch. Never throws: alerts are already
 * saved, and a failed text is logged, not retried.
 */
export async function deliverAlertTexts(
  store: DealStore,
  alerts: CreatedAlert[],
  cfg: AlertTextConfig,
  workspaceUrl: string | null,
  deps: { now?: Date; fetch?: typeof fetch } = {},
): Promise<{ sent: number; skipped: number; failed: number }> {
  const out = { sent: 0, skipped: 0, failed: 0 };
  if (!cfg.enabled || alerts.length === 0 || !store.alertTextTargets || !store.logAlertText)
    return out;
  let t: Targets;
  try {
    t = (await store.alertTextTargets(alerts.map((a) => a.alert_id))) as Targets;
  } catch {
    return out;
  }
  if (t.status !== "ok") return out;
  const body = composeAlertText(alerts, workspaceUrl);
  const quiet = inQuietHours(deps.now ?? new Date());
  const log = async (
    userId: string,
    status: "sent" | "failed" | "skipped",
    detail?: string,
    sid?: string,
  ) => {
    try {
      await store.logAlertText!(userId, alerts.length, status, detail ?? null, sid ?? null);
    } catch {
      /* the text went (or didn't); a log failure mustn't break the import */
    }
  };
  for (const r of t.recipients) {
    if (r.quiet_hours && quiet) {
      out.skipped++;
      await log(r.user_id, "skipped", "Quiet hours (9 PM–8 AM). The alert is in the app.");
      continue;
    }
    try {
      const res = await sendTwilioSms(
        cfg.twilio,
        { to: r.phone, body, from: t.from, messagingServiceSid: t.service },
        deps.fetch,
      );
      out.sent++;
      await log(r.user_id, "sent", undefined, res.sid);
    } catch (e) {
      out.failed++;
      await log(r.user_id, "failed", e instanceof Error ? e.message : "Send failed");
    }
  }
  return out;
}
