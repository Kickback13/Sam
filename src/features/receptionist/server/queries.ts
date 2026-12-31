import "server-only";

import { createClient } from "@/lib/supabase/server";

import { parseHours, type Hours, type Route } from "../routing";

export type ReceptionistSettings = {
  enabled: boolean;
  ringSeconds: number;
  ringFirst: boolean;
  aiBooking: boolean;
  aiLeads: boolean;
  hotAlerts: boolean;
  aiTransfer: boolean;
  transferTo: string | null;
  timeZone: string;
  hours: Hours;
  greetingEn: string | null;
  greetingEs: string | null;
  /** This workspace's own AI agent address (null = the app-wide one). */
  aiSipUri: string | null;
};

export async function getSettings(workspaceId: string): Promise<ReceptionistSettings> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("receptionist_settings")
    .select(
      "enabled, ring_seconds, ring_first, ai_booking, ai_leads, hot_alerts, ai_transfer, transfer_to, time_zone, hours, greeting_en, greeting_es, ai_sip_uri",
    )
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) throw error;
  return {
    enabled: data?.enabled ?? false,
    ringSeconds: data?.ring_seconds ?? 15,
    ringFirst: data?.ring_first ?? true,
    aiBooking: data?.ai_booking ?? false,
    aiLeads: data?.ai_leads ?? false,
    hotAlerts: data?.hot_alerts ?? false,
    aiTransfer: data?.ai_transfer ?? false,
    transferTo: data?.transfer_to ?? null,
    timeZone: data?.time_zone ?? "America/Los_Angeles",
    hours: parseHours(data?.hours),
    greetingEn: data?.greeting_en ?? null,
    greetingEs: data?.greeting_es ?? null,
    aiSipUri: data?.ai_sip_uri ?? null,
  };
}

export type RouteRow = Route & {
  description: string | null;
  assigneeUserId: string | null;
  active: boolean;
  position: number;
};

export async function listRoutes(workspaceId: string): Promise<RouteRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("receptionist_routes")
    .select(
      "id, name, description, forward_to, keywords, languages, assignee_user_id, is_default, active, position",
    )
    .eq("workspace_id", workspaceId)
    .order("position")
    .order("created_at");
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    forward_to: r.forward_to,
    keywords: r.keywords,
    languages: r.languages,
    is_default: r.is_default,
    assigneeUserId: r.assignee_user_id,
    active: r.active,
    position: r.position,
  }));
}

export async function hasActiveToken(workspaceId: string): Promise<boolean | null> {
  const supabase = await createClient();
  const { count, error } = await supabase
    .from("receptionist_tokens")
    .select("id", { count: "exact", head: true })
    .eq("workspace_id", workspaceId)
    .is("revoked_at", null);
  if (error) return null; // non-admins can't see tokens
  return (count ?? 0) > 0;
}

export type CallRow = {
  id: string;
  fromNumber: string | null;
  startedAt: string;
  durationSecs: number | null;
  language: string | null;
  outcome: "in_progress" | "answered" | "answered_by_ai" | "voicemail" | "missed";
  routeName: string | null;
  callerName: string | null;
  contactId: string | null;
  contactName: string | null;
  summary: string | null;
  summarySource: string | null;
  transcript: { role: string; text: string; at_secs: number | null }[];
  voicemailUrl: string | null;
  taskId: string | null;
  /** The deal a seller's call created or joined (ADR-081). */
  dealId: string | null;
  transferTo: string | null;
  transferStatus: "calling" | "answered" | "no_answer" | "failed" | null;
};

export async function listCalls(workspaceId: string): Promise<CallRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("receptionist_calls")
    .select(
      "id, from_number, started_at, duration_secs, language, outcome, route_name, caller_name, contact_id, summary, summary_source, transcript, voicemail_url, task_id, deal_id, transfer_to, transfer_status, contact:contacts!receptionist_calls_workspace_id_contact_id_fkey(full_name)",
    )
    .eq("workspace_id", workspaceId)
    .order("started_at", { ascending: false })
    .limit(200);
  if (error) throw error;
  return (data ?? []).map((c) => ({
    id: c.id,
    fromNumber: c.from_number,
    startedAt: c.started_at,
    durationSecs: c.duration_secs,
    language: c.language,
    outcome: c.outcome as CallRow["outcome"],
    routeName: c.route_name,
    callerName: c.caller_name,
    contactId: c.contact_id,
    contactName: c.contact?.full_name ?? null,
    summary: c.summary,
    summarySource: c.summary_source,
    transcript: Array.isArray(c.transcript) ? (c.transcript as CallRow["transcript"]) : [],
    voicemailUrl: c.voicemail_url,
    taskId: c.task_id,
    dealId: c.deal_id,
    transferTo: c.transfer_to,
    transferStatus: c.transfer_status as CallRow["transferStatus"],
  }));
}

export type DigestSettings = {
  enabled: boolean;
  sendWhenEmpty: boolean;
  smsRecipients: string[];
  emailRecipients: string[];
  hasKey: boolean;
  lastDay: string | null;
  lastStatus: "sending" | "sent" | "skipped" | "failed" | null;
  lastError: string | null;
  lastRunAt: string | null;
  lastCallCount: number | null;
};

/** Morning summary settings (ADR-056). The key itself is never readable. */
export async function getDigestSettings(workspaceId: string): Promise<DigestSettings> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("receptionist_digest_settings")
    .select(
      "enabled, send_when_empty, sms_recipients, email_recipients, key_created_at, last_day, last_status, last_error, last_run_at, last_call_count",
    )
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  if (error) throw error;
  return {
    enabled: data?.enabled ?? false,
    sendWhenEmpty: data?.send_when_empty ?? false,
    smsRecipients: data?.sms_recipients ?? [],
    emailRecipients: data?.email_recipients ?? [],
    hasKey: Boolean(data?.key_created_at),
    lastDay: data?.last_day ?? null,
    lastStatus: (data?.last_status as DigestSettings["lastStatus"]) ?? null,
    lastError: data?.last_error ?? null,
    lastRunAt: data?.last_run_at ?? null,
    lastCallCount: data?.last_call_count ?? null,
  };
}

/** The business's public booking page is on (and it's a business that has one). */
export async function bookingPageOn(workspaceId: string): Promise<boolean> {
  const supabase = await createClient();
  const [{ data: s }, { data: w }] = await Promise.all([
    supabase
      .from("booking_settings")
      .select("enabled")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    supabase.from("workspaces").select("business_type").eq("id", workspaceId).maybeSingle(),
  ]);
  return Boolean(s?.enabled) && w?.business_type === "real_estate";
}

export type AiMinutesUsage = {
  /** Seconds of AI-answered calls since `since` in this business. */
  hereSecs: number;
  /** The same across every non-demo business the viewer can see (one shared voice account). */
  totalSecs: number;
  /** Other businesses counted in `totalSecs`. */
  otherBusinesses: string[];
};

/**
 * AI minutes used since `since`. RLS limits the rows to the viewer's workspaces, so an owner or
 * admin of both businesses sees the shared total; a demo workspace only ever counts itself.
 */
export async function aiMinutesUsed(
  workspaceId: string,
  isDemo: boolean,
  since: Date,
): Promise<AiMinutesUsage> {
  const supabase = await createClient();
  let q = supabase
    .from("receptionist_calls")
    .select(
      "workspace_id, duration_secs, workspace:workspaces!receptionist_calls_workspace_id_fkey(name, is_demo)",
    )
    .eq("outcome", "answered_by_ai")
    .gte("started_at", since.toISOString())
    .limit(10_000);
  if (isDemo) q = q.eq("workspace_id", workspaceId);
  const { data, error } = await q;
  if (error) throw error;
  let hereSecs = 0;
  let totalSecs = 0;
  const others = new Set<string>();
  for (const c of data ?? []) {
    if (!isDemo && c.workspace?.is_demo) continue;
    const secs = c.duration_secs ?? 0;
    totalSecs += secs;
    if (c.workspace_id === workspaceId) hereSecs += secs;
    else if (c.workspace?.name) others.add(c.workspace.name);
  }
  return { hereSecs, totalSecs, otherBusinesses: [...others].sort() };
}
