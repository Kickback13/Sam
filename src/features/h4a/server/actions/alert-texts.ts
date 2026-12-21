"use server";

import { z } from "zod";

import { normalizePhone } from "@/lib/normalize";
import { zodFieldErrors, type ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

const prefsSchema = z
  .object({
    enabled: z.boolean(),
    quiet_hours: z.boolean(),
    consent: z.boolean(),
    phone: z
      .string()
      .trim()
      .transform((v) => (v ? (normalizePhone(v) ?? v) : null))
      .refine((v) => v === null || /^\+1[2-9]\d{9}$/.test(v), "Use a US mobile number"),
  })
  .refine((v) => !v.enabled || v.phone, {
    message: "Add your mobile number",
    path: ["phone"],
  })
  .refine((v) => !v.enabled || v.consent, {
    message: "Tick the box to agree to receive these texts",
    path: ["consent"],
  });

/**
 * Save the signed-in person's own deal-alert texting choice (H3, ADR-059).
 * RLS only allows a person's own row; nobody can opt someone else in.
 */
export async function saveAlertTextPrefs(input: {
  workspaceId: string;
  values: unknown;
}): Promise<ActionResult> {
  const ws = z.uuid().safeParse(input.workspaceId);
  if (!ws.success) return { ok: false, error: "Invalid request" };
  const parsed = prefsSchema.safeParse(input.values);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the highlighted fields",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { enabled, phone, quiet_hours } = parsed.data;
  const { error } = await ctx.supabase
    .from("h4a_alert_text_prefs")
    .upsert(
      { workspace_id: ws.data, user_id: ctx.user.id, enabled, phone, quiet_hours },
      { onConflict: "workspace_id,user_id" },
    );
  if (error) return { ok: false, error: friendlyDbError(error) };
  await writeAudit(ctx.supabase, {
    workspaceId: ws.data,
    actorId: ctx.user.id,
    action: enabled ? "alert_texts.opt_in" : "alert_texts.opt_out",
    entityType: "alert_texts",
    diff: { enabled, quiet_hours, phone_last4: phone ? phone.slice(-4) : null },
  });
  revalidateWorkspace();
  return { ok: true, data: undefined };
}
