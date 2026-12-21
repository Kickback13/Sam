import "server-only";

import { headers } from "next/headers";

import { toJson } from "@/lib/db/json";
import type { ServerSupabase } from "@/lib/supabase/server";
import { friendlyDbError } from "@/server/errors";

import { sendTwilioSms, SmsSendError, type SmsProviderConfig } from "../sms-provider";

/** This app's public origin, for Twilio's delivery-status callback. */
export async function requestOrigin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (/^(localhost|127\.)/.test(host) ? "http" : "https");
  return `${proto}://${host}`;
}

export type DeliverResult =
  | { ok: true; messageId: string }
  | { ok: false; stage: "queue" | "provider"; error: string; code: string | null };

/**
 * After the app's gates pass: queue the text (the database guard re-checks every gate and
 * the daily limits — the authority), call Twilio, record its answer and add it to the
 * contact's timeline. Used by one-to-one texts and by broadcasts, so both take the same path.
 */
export async function deliverGatedSms(
  db: ServerSupabase,
  input: {
    workspaceId: string;
    contactId: string;
    to: string;
    body: string;
    userId: string;
    cfg: SmsProviderConfig;
    messagingServiceSid: string | null;
    statusCallback: string;
    activityBody?: string;
  },
): Promise<DeliverResult> {
  const { data: queued, error: qErr } = await db
    .from("sms_messages")
    .insert({
      workspace_id: input.workspaceId,
      contact_id: input.contactId,
      direction: "out",
      status: "queued",
      to_number: input.to,
      body: input.body,
      sent_by: input.userId,
    })
    .select("id, from_number")
    .single();
  if (qErr)
    return {
      ok: false,
      stage: "queue",
      code: qErr.code ?? null,
      error: ["PT403", "PT429"].includes(qErr.code ?? "") ? qErr.message : friendlyDbError(qErr),
    };

  try {
    const r = await sendTwilioSms(input.cfg, {
      to: input.to,
      body: input.body,
      from: queued.from_number,
      messagingServiceSid: input.messagingServiceSid,
      statusCallback: input.statusCallback,
    });
    await db
      .from("sms_messages")
      .update({ status: "sent", provider_sid: r.sid })
      .eq("id", queued.id);
  } catch (err) {
    const message = err instanceof SmsSendError ? err.message : "Twilio couldn't send it.";
    await db
      .from("sms_messages")
      .update({ status: "failed", error: message.slice(0, 500) })
      .eq("id", queued.id);
    return { ok: false, stage: "provider", code: null, error: message };
  }

  const { error: aErr } = await db.from("activities").insert({
    workspace_id: input.workspaceId,
    type: "sms",
    subject_type: "contact",
    subject_id: input.contactId,
    body: input.activityBody ?? `Text sent: ${input.body}`,
    metadata: toJson({ direction: "out", message_id: queued.id }),
    created_by: input.userId,
  });
  if (aErr) console.error("sms activity insert failed", { code: aErr.code });
  return { ok: true, messageId: queued.id };
}
