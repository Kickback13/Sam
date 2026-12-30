import { looksUrgent } from "./digest";

/** Why a call is "hot" (ADR-082), or null when it isn't. */
export type HotReason = "urgent" | "seller" | "urgent_seller";

export function hotReason(opts: {
  summary: string | null;
  callerText: string;
  sellerLead: boolean;
}): HotReason | null {
  const urgent = looksUrgent(`${opts.summary ?? ""} ${opts.callerText}`);
  if (urgent && opts.sellerLead) return "urgent_seller";
  if (urgent) return "urgent";
  if (opts.sellerLead) return "seller";
  return null;
}

export type HotAlertClaim = {
  status: "ready";
  workspace_name: string;
  workspace_slug: string;
  recipients: string[];
  sms_from: string | null;
  sms_service: string | null;
  caller_name: string | null;
  from_number: string | null;
  summary: string | null;
  route_name: string | null;
  deal_id: string | null;
};

const LABEL: Record<HotReason, string> = {
  urgent: "Possibly urgent call",
  seller: "Seller lead",
  urgent_seller: "Possibly urgent seller lead",
};

function phone(n: string | null): string {
  const d = n?.replace(/\D/g, "") ?? "";
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10
    ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}`
    : n || "unknown number";
}

function clip(s: string, n: number) {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`;
}

/** The team text: who, why, a short summary and a link. Kept to two SMS segments. */
export function composeHotAlertSms(
  claim: HotAlertClaim,
  reason: HotReason,
  site: string | null,
): string {
  const who = claim.caller_name
    ? `${claim.caller_name}, ${phone(claim.from_number)}`
    : phone(claim.from_number);
  const link = !site
    ? ""
    : claim.deal_id
      ? `${site}/w/${claim.workspace_slug}/pipeline?deal=${claim.deal_id}`
      : `${site}/w/${claim.workspace_slug}/receptionist`;
  const head = `${claim.workspace_name}: ${LABEL[reason]} — ${who}.`;
  const route = claim.route_name ? ` Route: ${claim.route_name}.` : "";
  const room = 300 - head.length - route.length - link.length - 3;
  const summary = claim.summary && room > 20 ? ` "${clip(claim.summary, room)}"` : "";
  return `${head}${route}${summary}${link ? ` ${link}` : ""}`;
}
