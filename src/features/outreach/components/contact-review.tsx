import { checkEmail, checkSms, type SmsConsent } from "../compliance";
import type { MergeVars } from "../sequences";
import {
  gateSettings,
  getOutreachSettings,
  suppressionsForContact,
  toGateContact,
} from "../server/queries";
import { ContactReviewCard, type ReviewGate } from "./contact-review-card";

/** Sender name and mailing address are newsletter footer rules; a personal email doesn't use them. */
const FOOTER_ONLY = new Set(["no_sender", "no_mailing_address"]);

/**
 * "Ask for a Google review" on the contact page (ADR-066). Runs the same gates as
 * every other outreach: email needs no DNC, opt-out or do-not-send entry; a text
 * needs written consent, no STOP and texting hours. A person sends it themselves.
 */
export async function ContactReview({
  workspaceId,
  contactId,
  contact,
  vars,
  settingsHref,
}: {
  workspaceId: string;
  contactId: string;
  contact: {
    dnc: boolean;
    sms_consent: SmsConsent;
    sms_consent_at: string | null;
    email_opt_out: boolean;
    emails: unknown;
    phones: unknown;
  };
  vars: MergeVars;
  settingsHref: string;
}) {
  const gc = toGateContact(contact);
  const [settings, suppressions] = await Promise.all([
    getOutreachSettings(workspaceId),
    suppressionsForContact(workspaceId, gc),
  ]);
  const gs = gateSettings(settings);
  const email = checkEmail(gc, gs, suppressions);
  const emailBlocks = email.blocks.filter((b) => !FOOTER_ONLY.has(b.code));
  const sms = checkSms(gc, gs, suppressions, "marketing", new Date());
  const gates: Record<"email" | "text", ReviewGate> = {
    email: {
      to: emailBlocks.length === 0 ? email.to : null,
      reason: emailBlocks.map((b) => b.message).join(" · ") || null,
    },
    text: {
      to: sms.allowed ? sms.to : null,
      reason: sms.blocks.map((b) => b.message).join(" · ") || null,
    },
  };
  return (
    <ContactReviewCard
      contactId={contactId}
      dnc={contact.dnc}
      reviewUrl={settings.googleReviewUrl}
      gates={gates}
      vars={vars}
      settingsHref={settingsHref}
    />
  );
}
