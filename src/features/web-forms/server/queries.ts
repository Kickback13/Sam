import "server-only";

import { cache } from "react";

import { parseBrand, type Brand } from "@/lib/brand";
import { createClient } from "@/lib/supabase/server";

import { SLUG_RE, type SubmissionStatus, type Timeline, type WebFormKind } from "../forms";

export type PublicWebForm = {
  workspaceId: string;
  name: string;
  brand: Brand;
  form: WebFormKind;
  intro: string | null;
  positions: string[];
  /** Both links set → the seller form shows the texting opt-in. */
  smsOptin: { privacyUrl: string; smsTermsUrl: string } | null;
};

/** Display data for /f/[slug] (SECURITY DEFINER RPC; null while the form is off). */
export const getPublicWebForm = cache(async (slug: string): Promise<PublicWebForm | null> => {
  if (!SLUG_RE.test(slug) || slug.length > 60) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("web_form_public", { p_slug: slug });
  if (error) {
    console.error("web_form_public failed", { code: error.code });
    return null;
  }
  const row = data?.[0];
  if (!row) return null;
  return {
    workspaceId: row.workspace_id,
    name: row.name,
    brand: parseBrand(row.brand),
    form: row.form === "seller" ? "seller" : "job_application",
    intro: row.intro,
    positions: row.positions ?? [],
    smsOptin:
      row.privacy_url && row.sms_terms_url
        ? { privacyUrl: row.privacy_url, smsTermsUrl: row.sms_terms_url }
        : null,
  };
});

export type WebFormSettings = { enabled: boolean; intro: string | null; positions: string[] };

export const DEFAULT_POSITIONS = [
  "Framer",
  "Drywall",
  "Painter",
  "Carpenter",
  "Concrete",
  "Laborer",
  "Project manager",
  "Office",
];

export async function loadWebFormSettings(workspaceId: string): Promise<WebFormSettings> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("web_form_settings")
    .select("enabled, intro, positions")
    .eq("workspace_id", workspaceId)
    .maybeSingle();
  return data ?? { enabled: false, intro: null, positions: DEFAULT_POSITIONS };
}

export type WebFormSubmission = {
  id: string;
  form: WebFormKind;
  name: string;
  phone: string;
  email: string | null;
  message: string | null;
  propertyAddress: string | null;
  units: number | null;
  timeline: Timeline | null;
  position: string | null;
  experienceYears: number | null;
  smsConsent: boolean;
  contactId: string | null;
  status: SubmissionStatus;
  createdAt: string;
};

export async function loadSubmissions(
  workspaceId: string,
  view: "open" | "archived",
): Promise<WebFormSubmission[]> {
  const supabase = await createClient();
  let q = supabase
    .from("web_form_submissions")
    .select(
      "id, form, name, phone, email, message, property_address, units, timeline, position, experience_years, sms_consent, contact_id, status, created_at",
    )
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false })
    .limit(100);
  q = view === "archived" ? q.eq("status", "archived") : q.neq("status", "archived");
  const { data, error } = await q;
  if (error) {
    console.error("loadSubmissions failed", { code: error.code });
    return [];
  }
  return (data ?? []).map((r) => ({
    id: r.id,
    form: r.form as WebFormKind,
    name: r.name,
    phone: r.phone,
    email: r.email,
    message: r.message,
    propertyAddress: r.property_address,
    units: r.units,
    timeline: r.timeline as Timeline | null,
    position: r.position,
    experienceYears: r.experience_years,
    smsConsent: r.sms_consent,
    contactId: r.contact_id,
    status: r.status as SubmissionStatus,
    createdAt: r.created_at,
  }));
}
