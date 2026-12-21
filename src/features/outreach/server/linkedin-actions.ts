"use server";

import { z } from "zod";

import { toJson } from "@/lib/db/json";
import type { ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import { LINKEDIN_LIMIT } from "../linkedin";

const schema = z.object({
  workspaceId: z.uuid(),
  contactId: z.uuid(),
  kind: z.enum(["connect", "message"]),
  body: z.string().trim().min(1, "Write the message first").max(LINKEDIN_LIMIT.message),
});

/** Put "LinkedIn message sent" on the contact's timeline, after a person sent it on LinkedIn. */
export async function logLinkedInMessage(input: z.input<typeof schema>): Promise<ActionResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, contactId, kind, body } = parsed.data;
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
  const label = kind === "connect" ? "LinkedIn connection request sent" : "LinkedIn message sent";
  const { error } = await ctx.supabase.from("activities").insert({
    workspace_id: workspaceId,
    type: "note",
    subject_type: "contact",
    subject_id: contactId,
    body: `${label}:\n${body}`,
    occurred_at: new Date().toISOString(),
    metadata: toJson({ channel: "linkedin", kind }),
    created_by: ctx.user.id,
  });
  if (error) return { ok: false, error: friendlyDbError(error) };
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "linkedin.logged",
    entityType: "contact",
    entityId: contactId,
    diff: { kind, length: body.length },
  });
  revalidateWorkspace();
  return { ok: true, data: undefined };
}
