"use server";

import { z } from "zod";

import { toJson } from "@/lib/db/json";
import type { ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import { REVIEW_EMAIL_LIMIT } from "../review";

const schema = z.object({
  workspaceId: z.uuid(),
  contactId: z.uuid(),
  channel: z.enum(["email", "text"]),
  body: z.string().trim().min(1, "Write the message first").max(REVIEW_EMAIL_LIMIT),
});

/**
 * Put "Asked for a Google review" on the contact's timeline, after a person sent the
 * request from their own email or phone (ADR-066). Nothing is sent from here.
 */
export async function logReviewRequest(input: z.input<typeof schema>): Promise<ActionResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, contactId, channel, body } = parsed.data;
  const { data: c, error: cErr } = await ctx.supabase
    .from("contacts")
    .select("dnc")
    .eq("workspace_id", workspaceId)
    .eq("id", contactId)
    .is("deleted_at", null)
    .maybeSingle();
  if (cErr) return { ok: false, error: friendlyDbError(cErr) };
  if (!c) return { ok: false, error: "Contact not found" };
  if (c.dnc) return { ok: false, error: "This contact is marked do-not-contact." };
  const { error } = await ctx.supabase.from("activities").insert({
    workspace_id: workspaceId,
    type: "note",
    subject_type: "contact",
    subject_id: contactId,
    body: `Asked for a Google review (${channel === "text" ? "text" : "email"}):\n${body}`,
    occurred_at: new Date().toISOString(),
    metadata: toJson({ channel: "review_request", via: channel }),
    created_by: ctx.user.id,
  });
  if (error) return { ok: false, error: friendlyDbError(error) };
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "review_request.logged",
    entityType: "contact",
    entityId: contactId,
    diff: { channel, length: body.length },
  });
  revalidateWorkspace();
  return { ok: true, data: undefined };
}
