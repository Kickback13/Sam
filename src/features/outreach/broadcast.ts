/**
 * Text broadcast (ADR-063). Pure: who can get a broadcast text and what it says.
 * Off unless H4A_TEXT_BROADCAST=on. A broadcast is marketing, so every person needs
 * WRITTEN texting consent, and the usual gates apply: do-not-contact, STOP, landlines,
 * texting hours. The database still re-checks each text and its daily limits.
 */
import { checkSms, type Block, type GateSettings, type Suppressions } from "./compliance";
import { matchesAudience, type AudienceContact } from "./audience";
import type { Audience } from "./schema";

/** Most texts one broadcast sends (the database also caps a workspace at 300 a day). */
export const BROADCAST_MAX = 100;
export const BROADCAST_BODY_MAX = 1600;
export const STOP_FOOTER = "Reply STOP to opt out.";

export function textBroadcastEnabled(env: Record<string, string | undefined> = process.env) {
  return env.H4A_TEXT_BROADCAST === "on";
}

/** Adds the opt-out line unless the message already tells people how to stop. */
export function withStopFooter(body: string): string {
  const b = body.trim();
  return /\bstop\b/i.test(b) ? b : `${b}\n\n${STOP_FOOTER}`;
}

export type BroadcastPlan = {
  matched: number;
  ready: { contact: AudienceContact; to: string }[];
  blocked: { contact: AudienceContact; blocks: Block[] }[];
  /** Same number as someone earlier in the list: texted once. */
  duplicates: number;
  /** How many people each reason stops (one person can have several). */
  byCode: Record<string, number>;
};

export function planBroadcast(
  contacts: AudienceContact[],
  audience: Audience,
  settings: GateSettings,
  suppressions: Suppressions,
  now: Date,
): BroadcastPlan {
  const plan: BroadcastPlan = { matched: 0, ready: [], blocked: [], duplicates: 0, byCode: {} };
  const seen = new Set<string>();
  for (const contact of contacts) {
    if (!matchesAudience(contact, audience)) continue;
    plan.matched += 1;
    const gate = checkSms(contact, settings, suppressions, "marketing", now);
    if (!gate.allowed || !gate.to) {
      plan.blocked.push({ contact, blocks: gate.blocks });
      for (const b of gate.blocks) plan.byCode[b.code] = (plan.byCode[b.code] ?? 0) + 1;
      continue;
    }
    if (seen.has(gate.to)) {
      plan.duplicates += 1;
      continue;
    }
    seen.add(gate.to);
    plan.ready.push({ contact, to: gate.to });
  }
  return plan;
}
