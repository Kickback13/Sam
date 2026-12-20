"use server";

import { z } from "zod";

import { normalizePhone } from "@/lib/normalize";
import { zodFieldErrors, type ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import { digestSendingAllowed, previousDay, type DigestCall } from "../digest";
import { deliverDigest } from "./digest-job";

const ADMIN_ONLY = "Only an owner or admin can change the morning summary.";
const denied = (e: { code?: string } | null) =>
  e?.code === "42501" ? ADMIN_ONLY : friendlyDbError(e);

const list = (v: unknown) =>
  (typeof v === "string" ? v.split(/[,;\n]/) : Array.isArray(v) ? v : [])
    .map((x) => String(x).trim())
    .filter(Boolean);

const digestSchema = z.object({
  enabled: z.boolean(),
  send_when_empty: z.boolean(),
  sms_recipients: z
    .preprocess(list, z.array(z.string()))
    .transform((xs) => xs.map((x) => normalizePhone(x) ?? x))
    .refine(
      (xs) => xs.every((x) => /^\+1[2-9]\d{9}$/.test(x)),
      "Use US numbers, e.g. (619) 555-0100",
    )
    .refine((xs) => xs.length <= 5, "Up to 5 numbers")
    .transform((xs) => [...new Set(xs)]),
  email_recipients: z
    .preprocess(list, z.array(z.email("Check the email addresses")))
    .refine((xs) => xs.length <= 5, "Up to 5 addresses")
    .transform((xs) => [...new Set(xs.map((x) => x.toLowerCase()))]),
});

export async function saveDigestSettings(input: {
  workspaceId: string;
  values: unknown;
}): Promise<ActionResult> {
  const ws = z.uuid().safeParse(input.workspaceId);
  const parsed = digestSchema.safeParse(input.values);
  if (!ws.success) return { ok: false, error: "Invalid request" };
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the highlighted fields",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const created = await ctx.supabase
    .from("receptionist_digest_settings")
    .upsert({ workspace_id: ws.data }, { onConflict: "workspace_id", ignoreDuplicates: true });
  if (created.error) return { ok: false, error: denied(created.error) };
  const { data: saved, error } = await ctx.supabase
    .from("receptionist_digest_settings")
    .update({ ...parsed.data, updated_by: ctx.user.id })
    .eq("workspace_id", ws.data)
    .select("workspace_id");
  if (!error && !saved?.length) return { ok: false, error: ADMIN_ONLY };
  if (error) return { ok: false, error: denied(error) };
  await writeAudit(ctx.supabase, {
    workspaceId: ws.data,
    actorId: ctx.user.id,
    action: "receptionist.digest_updated",
    entityType: "receptionist",
    diff: {
      enabled: parsed.data.enabled,
      send_when_empty: parsed.data.send_when_empty,
      sms_recipients: parsed.data.sms_recipients.length,
      email_recipients: parsed.data.email_recipients.length,
    },
  });
  revalidateWorkspace();
  return { ok: true, data: undefined };
}

/** New job key for this business (replaces the old one). Returned once. */
export async function createDigestKey(input: {
  workspaceId: string;
}): Promise<ActionResult<{ key: string }>> {
  const ws = z.uuid().safeParse(input.workspaceId);
  if (!ws.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { data, error } = await ctx.supabase.rpc("receptionist_digest_create_key", {
    p_workspace_id: ws.data,
  });
  if (error || !data) return { ok: false, error: denied(error) };
  revalidateWorkspace();
  return { ok: true, data: { key: data } };
}

/**
 * Send yesterday's summary now, marked [TEST], to the saved recipients. Runs
 * under the admin's session (RLS); doesn't count as the day's real summary.
 */
export async function sendDigestTest(input: {
  workspaceId: string;
}): Promise<ActionResult<{ calls: number; delivered: number }>> {
  const ws = z.uuid().safeParse(input.workspaceId);
  if (!ws.success) return { ok: false, error: "Invalid request" };
  if (!digestSendingAllowed())
    return { ok: false, error: "Test sends only work on the live site, not on previews." };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const sb = ctx.supabase;

  const [{ data: member }, { data: d }, { data: rs }, { data: sms }, { data: w }] =
    await Promise.all([
      sb
        .from("workspace_members")
        .select("role")
        .eq("workspace_id", ws.data)
        .eq("user_id", ctx.user.id)
        .maybeSingle(),
      sb
        .from("receptionist_digest_settings")
        .select("sms_recipients, email_recipients")
        .eq("workspace_id", ws.data)
        .maybeSingle(),
      sb
        .from("receptionist_settings")
        .select("time_zone")
        .eq("workspace_id", ws.data)
        .maybeSingle(),
      sb
        .from("sms_settings")
        .select("from_number, messaging_service_sid")
        .eq("workspace_id", ws.data)
        .maybeSingle(),
      sb.from("workspaces").select("name, slug").eq("id", ws.data).maybeSingle(),
    ]);
  if (!member || !["owner", "admin"].includes(member.role)) return { ok: false, error: ADMIN_ONLY };
  if (!d || (d.sms_recipients.length === 0 && d.email_recipients.length === 0))
    return { ok: false, error: "Save at least one phone number first." };
  if (!w) return { ok: false, error: "Workspace not found." };

  const tz = rs?.time_zone ?? "America/Los_Angeles";
  const day = previousDay(new Date(), tz);
  const next = new Date(`${day}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  // Wide UTC window, then keep the calls whose local date is `day`.
  const { data: rows, error } = await sb
    .from("receptionist_calls")
    .select(
      "id, started_at, outcome, caller_name, from_number, summary, language, contact_id, task_id",
    )
    .eq("workspace_id", ws.data)
    .in("outcome", ["answered_by_ai", "voicemail", "missed"])
    .gte("started_at", new Date(Date.parse(`${day}T00:00:00Z`) - 14 * 3600_000).toISOString())
    .lt("started_at", new Date(next.getTime() + 14 * 3600_000).toISOString())
    .order("started_at")
    .limit(200);
  if (error) return { ok: false, error: friendlyDbError(error) };
  const localDay = (iso: string) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date(iso));
  const calls = (rows ?? [])
    .filter((c) => localDay(c.started_at) === day)
    .slice(0, 50) as DigestCall[];

  const { delivered, errors } = await deliverDigest(
    {
      status: "ready",
      workspace_name: w.name,
      workspace_slug: w.slug,
      time_zone: tz,
      calls,
      send_when_empty: true,
      sms_recipients: d.sms_recipients,
      email_recipients: d.email_recipients,
      sms_from: sms?.from_number ?? null,
      sms_service: sms?.messaging_service_sid ?? null,
    },
    day,
    { test: true },
  );
  await writeAudit(sb, {
    workspaceId: ws.data,
    actorId: ctx.user.id,
    action: "receptionist.digest_test",
    entityType: "receptionist",
    diff: { calls: calls.length, delivered, failed: errors.length },
  });
  if (delivered === 0) return { ok: false, error: errors.join("; ") || "Nothing was sent." };
  return { ok: true, data: { calls: calls.length, delivered } };
}
