import "server-only";

import { siteUrl } from "@/features/h4a/server/config";
import { sendTwilioSms, smsProviderConfig } from "@/features/outreach/sms-provider";

import { digestSendingAllowed } from "../digest";
import { composeHotAlertSms, type HotAlertClaim, type HotReason } from "../hot-alert";

export type HotAlertDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  /** Where links point when NEXT_PUBLIC_SITE_URL / Vercel's address isn't set. */
  fallbackSite?: string | null;
};

export type HotAlertOutcome =
  | { status: "not_connected" | "preview" | "off" | "done" | "no_recipients" | "limited" | "error" }
  | { status: "sent" | "failed"; delivered: number; errors: string[] };

/**
 * Text the team about one hot call (ADR-082). Only to the team numbers the database hands
 * back (the morning summary's), never to the caller; never from a Vercel preview.
 */
export async function sendHotAlert(
  token: string,
  callId: string,
  reason: HotReason,
  deps: HotAlertDeps,
): Promise<HotAlertOutcome> {
  const env = deps.env ?? process.env;
  if (!digestSendingAllowed(env)) return { status: "preview" };
  const cfg = smsProviderConfig(env);
  if (!cfg.connected) return { status: "not_connected" };

  const { data, error } = await deps.rpc("receptionist_hot_alert_claim", {
    p_token: token,
    p_call_id: callId,
    p_reason: reason,
  });
  if (error || !data || typeof data !== "object") return { status: "error" };
  const claim = data as { status: string } & Partial<HotAlertClaim>;
  if (claim.status !== "ready") return { status: claim.status as "off" };

  const ready = claim as HotAlertClaim;
  const body = composeHotAlertSms(ready, reason, siteUrl(env) ?? deps.fallbackSite ?? null);
  const errors: string[] = [];
  let delivered = 0;
  for (const to of ready.recipients) {
    try {
      await sendTwilioSms(
        cfg,
        { to, body, from: ready.sms_from, messagingServiceSid: ready.sms_service },
        deps.fetch,
      );
      delivered++;
    } catch (err) {
      errors.push(`Text to …${to.slice(-4)}: ${err instanceof Error ? err.message : "failed"}`);
    }
  }
  await deps.rpc("receptionist_hot_alert_finish", {
    p_token: token,
    p_call_id: callId,
    p_delivered: delivered,
    p_error: errors.length ? errors.join("; ").slice(0, 300) : null,
  });
  return { status: delivered > 0 ? "sent" : "failed", delivered, errors };
}
