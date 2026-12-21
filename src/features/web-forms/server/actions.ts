"use server";

import { createHash } from "node:crypto";

import { headers } from "next/headers";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";
import { zodFieldErrors, type ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import {
  publicWebFormSchema,
  SAFE_DB_CODES,
  sellerConsentText,
  SUBMISSION_STATUSES,
  webFormSettingsSchema,
  type PublicWebFormInput,
} from "../forms";
import { getPublicWebForm } from "./queries";

const GENERIC_ERROR = "Something went wrong. Please try again or call us.";
const ADMIN_ONLY = "Only an owner or admin can change the web form.";

/** Salted, daily-rotating hash of the visitor's IP, used only for rate limiting. */
async function clientKey(slug: string): Promise<string | null> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim() || null;
  if (!ip) return null;
  const day = new Date().toISOString().slice(0, 10);
  return createHash("sha256").update(`web-form:${slug}:${day}:${ip}`).digest("hex");
}

/** Public form (no sign-in). The database function re-checks everything and applies the limits. */
export async function submitWebForm(
  input: PublicWebFormInput,
): Promise<ActionResult<{ id: string }>> {
  const parsed = publicWebFormSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check the form",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  const v = parsed.data;
  // Bots fill in the hidden field; pretend it worked and store nothing.
  if (v.website) return { ok: true, data: { id: "00000000-0000-0000-0000-000000000000" } };

  const page = await getPublicWebForm(v.slug);
  if (!page || page.form !== v.form) return { ok: false, error: "This form is not available" };
  const seller = v.form === "seller" ? v : null;
  const job = v.form === "job_application" ? v : null;
  // The consent sentence is built here from the business name, and only when the opt-in is shown.
  const consent = Boolean(seller?.smsConsent && page.smsOptin);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("web_form_submit", {
    p_slug: v.slug,
    p_name: v.name,
    p_phone: v.phone,
    p_email: (v.email ?? null) as string,
    p_message: (v.message ?? null) as string,
    p_property_address: (seller?.propertyAddress ?? null) as string,
    p_units: (seller?.units ?? null) as number,
    p_timeline: (seller?.timeline ?? null) as string,
    p_position: (job?.position ?? null) as string,
    p_experience_years: (job?.experienceYears ?? null) as number,
    p_sms_consent: consent,
    p_sms_consent_text: (consent ? sellerConsentText(page.name) : null) as string,
    p_page_url: (v.pageUrl ?? null) as string,
    p_client_key: ((await clientKey(v.slug)) ?? null) as string,
  });
  if (error) {
    if (SAFE_DB_CODES.includes(error.code ?? "")) return { ok: false, error: error.message };
    console.error("web_form_submit failed", { code: error.code });
    return { ok: false, error: GENERIC_ERROR };
  }
  if (!data) return { ok: false, error: GENERIC_ERROR };
  return { ok: true, data: { id: data } };
}

/** Owner/admin: switch the form on or off, set the intro and (AZH) the position list. */
export async function saveWebFormSettings(
  input: z.input<typeof webFormSettingsSchema>,
): Promise<ActionResult> {
  const parsed = webFormSettingsSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Check the form",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  const v = parsed.data;
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;

  const created = await ctx.supabase
    .from("web_form_settings")
    .upsert(
      { workspace_id: v.workspaceId, updated_by: ctx.user.id },
      { onConflict: "workspace_id", ignoreDuplicates: true },
    );
  if (created.error)
    return {
      ok: false,
      error: created.error.code === "42501" ? ADMIN_ONLY : friendlyDbError(created.error),
    };
  const { data, error } = await ctx.supabase
    .from("web_form_settings")
    .update({
      enabled: v.enabled,
      intro: v.intro,
      positions: v.positions,
      updated_by: ctx.user.id,
    })
    .eq("workspace_id", v.workspaceId)
    .select("workspace_id");
  if (error)
    return { ok: false, error: error.code === "42501" ? ADMIN_ONLY : friendlyDbError(error) };
  if (!data?.length) return { ok: false, error: ADMIN_ONLY };
  await writeAudit(ctx.supabase, {
    workspaceId: v.workspaceId,
    actorId: ctx.user.id,
    action: "web_form.settings_saved",
    entityType: "web_form",
    diff: { enabled: v.enabled, positions: v.positions.length },
  });
  revalidateWorkspace();
  return { ok: true, data: undefined };
}

const statusSchema = z.object({
  workspaceId: z.uuid(),
  submissionId: z.uuid(),
  status: z.enum(SUBMISSION_STATUSES),
});

/** Writers: mark a submission reviewed, archive it, or move it back to new. */
export async function setSubmissionStatus(
  input: z.input<typeof statusSchema>,
): Promise<ActionResult> {
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const { workspaceId, submissionId, status } = parsed.data;
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { data, error } = await ctx.supabase
    .from("web_form_submissions")
    .update({ status })
    .eq("workspace_id", workspaceId)
    .eq("id", submissionId)
    .select("id");
  if (error) return { ok: false, error: friendlyDbError(error) };
  if (!data?.length) return { ok: false, error: "Only owners, admins and agents can do that." };
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "web_form.submission_status",
    entityType: "web_form_submission",
    entityId: submissionId,
    diff: { status },
  });
  revalidateWorkspace();
  return { ok: true, data: undefined };
}
