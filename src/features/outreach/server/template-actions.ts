"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { zodFieldErrors, type ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import { improveTemplate, type ImproveResult } from "../ai-improve";
import { TEMPLATE_CHANNELS, templateInputSchema } from "../templates";

const VIEWER = "Viewers can't change templates.";
const denied = (code: string | undefined, fallback: string) =>
  code === "42501" ? VIEWER : fallback;

const saveSchema = z.object({
  workspaceId: z.uuid(),
  id: z.uuid().nullish(),
  template: z.unknown(),
});

/** Add a template, or change an existing one's name, subject or wording (not its channel). */
export async function saveTemplate(
  input: z.input<typeof saveSchema>,
): Promise<ActionResult<{ id: string }>> {
  const env = saveSchema.safeParse(input);
  if (!env.success) return { ok: false, error: "Invalid request" };
  const parsed = templateInputSchema.safeParse(env.data.template);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the highlighted fields",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, id } = env.data;
  const t = parsed.data;

  if (id) {
    const { data, error } = await ctx.supabase
      .from("outreach_templates")
      .update({ name: t.name, subject: t.subject, body: t.body, updated_by: ctx.user.id })
      .eq("id", id)
      .eq("workspace_id", workspaceId)
      .eq("channel", t.channel)
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, error: denied(error.code, friendlyDbError(error)) };
    if (!data) return { ok: false, error: "That template wasn't found, or you can't change it." };
    await writeAudit(ctx.supabase, {
      workspaceId,
      actorId: ctx.user.id,
      action: "template.updated",
      entityType: "outreach_template",
      entityId: id,
      diff: { name: t.name, channel: t.channel },
    });
    revalidatePath("/w/[slug]/outreach", "layout");
    return { ok: true, data: { id } };
  }

  const { data, error } = await ctx.supabase
    .from("outreach_templates")
    .insert({ workspace_id: workspaceId, ...t, created_by: ctx.user.id, updated_by: ctx.user.id })
    .select("id")
    .single();
  if (error) return { ok: false, error: denied(error.code, friendlyDbError(error)) };
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "template.created",
    entityType: "outreach_template",
    entityId: data.id,
    diff: { name: t.name, channel: t.channel },
  });
  revalidatePath("/w/[slug]/outreach", "layout");
  return { ok: true, data: { id: data.id } };
}

const archiveSchema = z.object({ workspaceId: z.uuid(), id: z.uuid(), archived: z.boolean() });

/** Archive a template (hidden from pickers) or bring it back. Templates are never removed. */
export async function setTemplateArchived(
  input: z.input<typeof archiveSchema>,
): Promise<ActionResult> {
  const parsed = archiveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, id, archived } = parsed.data;
  const { data, error } = await ctx.supabase
    .from("outreach_templates")
    .update({ archived_at: archived ? new Date().toISOString() : null, updated_by: ctx.user.id })
    .eq("id", id)
    .eq("workspace_id", workspaceId)
    .select("id")
    .maybeSingle();
  if (error) return { ok: false, error: denied(error.code, friendlyDbError(error)) };
  if (!data) return { ok: false, error: "That template wasn't found, or you can't change it." };
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: archived ? "template.archived" : "template.restored",
    entityType: "outreach_template",
    entityId: id,
  });
  revalidatePath("/w/[slug]/outreach", "layout");
  return { ok: true, data: undefined };
}

const improveSchema = z.object({
  workspaceId: z.uuid(),
  channel: z.enum(TEMPLATE_CHANNELS),
  subject: z.string().max(200).nullish(),
  body: z.string().trim().min(1).max(20000),
  request: z.string().trim().max(300).nullish(),
});

/**
 * Ask the AI for a better version of a template's wording. Writers only (each call is
 * billed to Sam's Anthropic account). Returns a suggestion; nothing is saved here.
 */
export async function suggestTemplateImprovement(
  input: z.input<typeof improveSchema>,
): Promise<ActionResult<Extract<ImproveResult, { status: "ok" }>>> {
  const parsed = improveSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: "Write the message first (up to 20,000 characters)." };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, channel, subject, body, request } = parsed.data;
  const { data: member } = await ctx.supabase
    .from("workspace_members")
    .select("role")
    .eq("workspace_id", workspaceId)
    .eq("user_id", ctx.user.id)
    .maybeSingle();
  if (!member || member.role === "viewer")
    return { ok: false, error: "Viewers can't use AI improve." };

  const result = await improveTemplate({
    channel,
    subject: subject?.trim() || null,
    body,
    request: request || null,
  });
  if (result.status !== "ok") return { ok: false, error: result.message };
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "template.ai_suggested",
    entityType: "outreach_template",
    diff: { channel, model: result.model },
  });
  return { ok: true, data: result };
}
