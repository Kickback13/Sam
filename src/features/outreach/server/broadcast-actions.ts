"use server";

import { z } from "zod";

import type { ActionResult } from "@/lib/validation/common";
import {
  actionContext,
  NOT_SIGNED_IN,
  revalidateWorkspace,
  type ActionContext,
} from "@/server/action-context";
import { writeAudit } from "@/server/audit";

import {
  BROADCAST_BODY_MAX,
  BROADCAST_MAX,
  planBroadcast,
  textBroadcastEnabled,
  withStopFooter,
  type BroadcastPlan,
} from "../broadcast";
import { BLOCK_LABELS, type BlockCode } from "../compliance";
import { audienceSchema } from "../schema";
import { renderTemplate } from "../sequences";
import { smsProviderConfig } from "../sms-provider";
import {
  gateSettings,
  getOutreachSettings,
  loadAudienceContacts,
  loadSuppressions,
} from "./queries";
import { deliverGatedSms, requestOrigin } from "./sms-deliver";

const OFF = "Text broadcasts are switched off (H4A_TEXT_BROADCAST).";

const bodySchema = z
  .string()
  .trim()
  .min(1, "Write the message")
  .refine((b) => !/\{(first_name|last_name|full_name|company)\}/.test(b), {
    message: "Broadcasts send the same words to everyone; only {my_name} can be filled in.",
  });

/** Everything a broadcast needs before it can send, or the plain reason it can't. */
async function ready(ctx: ActionContext, workspaceId: string) {
  if (!textBroadcastEnabled()) return { error: OFF } as const;
  const cfg = smsProviderConfig();
  if (!cfg.connected)
    return { error: "Texting isn't connected yet (Twilio account not set up)." } as const;
  const [{ data: member }, { data: settings }] = await Promise.all([
    ctx.supabase
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
    ctx.supabase
      .from("sms_settings")
      .select("enabled, messaging_service_sid")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
  ]);
  if (!member || member.role === "viewer")
    return { error: "Viewers can't send broadcasts." } as const;
  if (!settings?.enabled)
    return { error: "Texting is switched off. An owner or admin can turn it on." } as const;
  return { cfg, settings } as const;
}

async function plan(
  ctx: ActionContext,
  workspaceId: string,
  audience: z.output<typeof audienceSchema>,
) {
  const [contacts, outreach, suppressions] = await Promise.all([
    loadAudienceContacts(workspaceId, ctx.supabase),
    getOutreachSettings(workspaceId, ctx.supabase),
    loadSuppressions(workspaceId, ctx.supabase),
  ]);
  return planBroadcast(contacts, audience, gateSettings(outreach), suppressions, new Date());
}

export type BroadcastPreview = {
  matched: number;
  ready: number;
  willSend: number;
  duplicates: number;
  reasons: { label: string; count: number }[];
  skipped: { id: string; name: string; reasons: string[] }[];
};

function toPreview(p: BroadcastPlan): BroadcastPreview {
  return {
    matched: p.matched,
    ready: p.ready.length,
    willSend: Math.min(p.ready.length, BROADCAST_MAX),
    duplicates: p.duplicates,
    reasons: Object.entries(p.byCode)
      .map(([code, count]) => ({ label: BLOCK_LABELS[code as BlockCode] ?? code, count }))
      .sort((a, b) => b.count - a.count),
    skipped: p.blocked.slice(0, 200).map(({ contact, blocks }) => ({
      id: contact.id,
      name: contact.name,
      reasons: blocks.map((b) => b.message),
    })),
  };
}

const previewSchema = z.object({ workspaceId: z.uuid(), audience: audienceSchema });

/** Who would get the broadcast right now, and who is skipped and why. Sends nothing. */
export async function previewTextBroadcast(
  input: z.input<typeof previewSchema>,
): Promise<ActionResult<BroadcastPreview>> {
  const parsed = previewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  if (!textBroadcastEnabled()) return { ok: false, error: OFF };
  return {
    ok: true,
    data: toPreview(await plan(ctx, parsed.data.workspaceId, parsed.data.audience)),
  };
}

const sendSchema = z.object({
  workspaceId: z.uuid(),
  audience: audienceSchema,
  body: bodySchema,
  /** The count the person reviewed; the send is refused if the audience changed since. */
  expectedCount: z.number().int().min(1).max(BROADCAST_MAX),
});

export type BroadcastResult = { sent: number; failed: number; stoppedAt: string | null };

/**
 * A person sends one message to a reviewed audience. Each text goes through the same
 * path as a one-to-one text: app gates (marketing: written consent), the database guard
 * (gates again + daily limits), then Twilio. Stops at the first daily-limit refusal.
 */
export async function sendTextBroadcast(
  input: z.input<typeof sendSchema>,
): Promise<ActionResult<BroadcastResult>> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the message" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, audience, expectedCount } = parsed.data;
  const r = await ready(ctx, workspaceId);
  if ("error" in r) return { ok: false, error: r.error! };

  const body = withStopFooter(renderTemplate(parsed.data.body, { my_name: ctx.user.name }));
  if (body.length > BROADCAST_BODY_MAX)
    return { ok: false, error: "With the opt-out line it's over 1,600 characters. Shorten it." };

  const p = await plan(ctx, workspaceId, audience);
  const recipients = p.ready.slice(0, BROADCAST_MAX);
  if (recipients.length !== expectedCount)
    return {
      ok: false,
      error: `The audience changed (${recipients.length} now, ${expectedCount} when you checked). Check it again before sending.`,
    };

  const statusCallback = `${await requestOrigin()}/api/sms/status`;
  let sent = 0;
  let failed = 0;
  let stoppedAt: string | null = null;
  for (const { contact, to } of recipients) {
    const d = await deliverGatedSms(ctx.supabase, {
      workspaceId,
      contactId: contact.id,
      to,
      body,
      userId: ctx.user.id,
      cfg: r.cfg,
      messagingServiceSid: r.settings.messaging_service_sid,
      statusCallback,
      activityBody: `Broadcast text sent: ${body}`,
    });
    if (d.ok) sent += 1;
    else {
      failed += 1;
      if (d.code === "PT429") {
        stoppedAt = d.error;
        break;
      }
    }
  }
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "sms.broadcast",
    entityType: "sms_broadcast",
    diff: { audience, recipients: recipients.length, sent, failed, stopped: stoppedAt },
  });
  revalidateWorkspace();
  return { ok: true, data: { sent, failed, stoppedAt } };
}
