import "server-only";

import { createClient } from "@/lib/supabase/server";

import type { WonDeal } from "../review-queue";

/** Enough for a year of won jobs or closings; the list is for people, not reports. */
const MAX_DEALS = 500;
const CHUNK = 200;

const filled = (v: unknown) =>
  Array.isArray(v) && v.some((x) => typeof (x as { value?: unknown })?.value === "string");

/**
 * Won deals with a primary contact (ADR-067), plus the latest logged review request
 * per contact. Runs under the viewer's session, so RLS keeps it to their workspace.
 */
export async function loadReviewQueueInputs(
  workspaceId: string,
): Promise<{ deals: WonDeal[]; askedAt: Map<string, string> }> {
  const supabase = await createClient();
  const { data: stages, error: sErr } = await supabase
    .from("pipeline_stages")
    .select("id, name")
    .eq("workspace_id", workspaceId)
    .eq("is_won", true);
  if (sErr) throw sErr;
  if (!stages?.length) return { deals: [], askedAt: new Map() };
  const stageName = new Map(stages.map((s) => [s.id, s.name]));

  const { data: rows, error: dErr } = await supabase
    .from("deals")
    .select(
      "id, title, stage_id, stage_entered_at, closed_at, contact:contacts!deals_workspace_id_primary_contact_id_fkey(id, full_name, dnc, emails, phones, deleted_at)",
    )
    .eq("workspace_id", workspaceId)
    .in("stage_id", [...stageName.keys()])
    .is("deleted_at", null)
    .not("primary_contact_id", "is", null)
    .order("stage_entered_at", { ascending: false })
    .limit(MAX_DEALS);
  if (dErr) throw dErr;

  const deals: WonDeal[] = [];
  for (const r of rows ?? []) {
    const c = Array.isArray(r.contact) ? r.contact[0] : r.contact;
    if (!c || c.deleted_at) continue;
    deals.push({
      dealId: r.id,
      title: r.title,
      stageName: stageName.get(r.stage_id) ?? "Won",
      wonAt: r.closed_at ?? r.stage_entered_at,
      contact: {
        id: c.id,
        name: c.full_name?.trim() || "Unnamed contact",
        dnc: c.dnc,
        hasEmail: filled(c.emails),
        hasPhone: filled(c.phones),
      },
    });
  }

  const askedAt = new Map<string, string>();
  const ids = [...new Set(deals.map((d) => d.contact.id))];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data: acts, error: aErr } = await supabase
      .from("activities")
      .select("subject_id, occurred_at")
      .eq("workspace_id", workspaceId)
      .eq("subject_type", "contact")
      .eq("metadata->>channel", "review_request")
      .in("subject_id", ids.slice(i, i + CHUNK))
      .order("occurred_at", { ascending: false });
    if (aErr) throw aErr;
    for (const a of acts ?? [])
      if (!askedAt.has(a.subject_id)) askedAt.set(a.subject_id, a.occurred_at);
  }
  return { deals, askedAt };
}
