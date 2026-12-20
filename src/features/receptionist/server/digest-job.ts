import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import { siteUrl } from "@/features/h4a/server/config";
import { sendTwilioSms, smsProviderConfig } from "@/features/outreach/sms-provider";
import type { Database } from "@/lib/db/types";
import { supabasePublishableKey, supabaseUrl } from "@/lib/env";

import {
  composeDigestEmail,
  composeDigestSms,
  digestEmailConfig,
  digestSendingAllowed,
  type DigestCall,
  type DigestData,
} from "../digest";

export type DigestDeps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
};

type Claim =
  | { status: "off" | "done" }
  | (DigestData & {
      status: "ready";
      send_when_empty: boolean;
      sms_recipients: string[];
      email_recipients: string[];
      sms_from: string | null;
      sms_service: string | null;
    });

export type DigestOutcome = {
  status: "off" | "done" | "skipped" | "sent" | "failed";
  calls?: number;
  delivered?: number;
  errors?: string[];
};

/** Publishable-key client, no session (role anon): the job key is its only capability. */
export function digestDeps(): DigestDeps {
  const client = createSupabaseClient<Database>(supabaseUrl(), supabasePublishableKey(), {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return {
    rpc: (fn, args) =>
      (client.rpc as unknown as DigestDeps["rpc"])(fn, args) as Promise<{
        data: unknown;
        error: unknown;
      }>,
  };
}

/** Sends one channel's messages; returns how many went out and why the rest didn't. */
export async function deliverDigest(
  claim: Extract<Claim, { status: "ready" }>,
  day: string,
  opts: { env?: Record<string, string | undefined>; fetch?: typeof fetch; test?: boolean },
): Promise<{ delivered: number; errors: string[] }> {
  const env = opts.env ?? process.env;
  const site = siteUrl(env);
  const errors: string[] = [];
  let delivered = 0;

  if (claim.sms_recipients.length > 0) {
    const cfg = smsProviderConfig(env);
    const body = composeDigestSms(claim, day, site, { test: opts.test });
    for (const to of claim.sms_recipients) {
      try {
        await sendTwilioSms(
          cfg,
          { to, body, from: claim.sms_from, messagingServiceSid: claim.sms_service },
          opts.fetch,
        );
        delivered++;
      } catch (err) {
        errors.push(`Text to …${to.slice(-4)}: ${err instanceof Error ? err.message : "failed"}`);
      }
    }
  }

  const mail = digestEmailConfig(env);
  if (claim.email_recipients.length > 0 && mail.enabled) {
    const msg = composeDigestEmail(claim, day, site, { test: opts.test });
    const f = opts.fetch ?? fetch;
    try {
      const res = await f("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${mail.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: mail.from,
          to: claim.email_recipients,
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
        }),
      });
      if (!res.ok) throw new Error(`Resend returned ${res.status}`);
      delivered += claim.email_recipients.length;
    } catch (err) {
      errors.push(`Email: ${err instanceof Error ? err.message : "failed"}`);
    }
  }
  if (claim.sms_recipients.length === 0 && !(claim.email_recipients.length > 0 && mail.enabled))
    errors.push("No one to send it to: add a phone number under Morning summary.");
  return { delivered, errors };
}

/**
 * One business, one day: claim → (skip | send) → record. Safe to retry: the
 * database hands out a day once, and a failed run can be claimed again.
 */
export async function runDigest(
  key: string,
  day: string,
  deps: DigestDeps,
): Promise<DigestOutcome> {
  const env = deps.env ?? process.env;
  if (!digestSendingAllowed(env)) return { status: "off", errors: ["Not on production"] };

  const { data, error } = await deps.rpc("receptionist_digest_claim", { p_key: key, p_day: day });
  if (error) throw new Error("Couldn't load the morning summary (check the key).");
  const claim = data as Claim;
  if (claim.status !== "ready") return { status: claim.status };

  const calls = (claim.calls ?? []) as DigestCall[];
  const finish = (status: "sent" | "skipped" | "failed", err: string | null) =>
    deps.rpc("receptionist_digest_finish", {
      p_key: key,
      p_day: day,
      p_status: status,
      p_error: err,
      p_call_count: calls.length,
    });

  if (calls.length === 0 && !claim.send_when_empty) {
    await finish("skipped", null);
    return { status: "skipped", calls: 0 };
  }
  const { delivered, errors } = await deliverDigest(claim, day, { env, fetch: deps.fetch });
  const status = delivered > 0 ? "sent" : "failed";
  await finish(status, errors.length ? errors.join("; ") : null);
  return { status, calls: calls.length, delivered, errors };
}
