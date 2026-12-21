/**
 * Google review requests (ADR-066). Pure: the starter wording per business and the
 * links that open a person's own email or texts with the message filled in. The app
 * never sends a review request; a person does, from their own email or phone.
 */
import { renderTemplate, type MergeVars } from "./sequences";

export type ReviewChannel = "email" | "text";

export const REVIEW_CHANNEL_LABEL: Record<ReviewChannel, string> = {
  email: "Email",
  text: "Text",
};

/** Texts stay within 1,600 characters, like every other text in the app. */
export const REVIEW_TEXT_LIMIT = 1600;
export const REVIEW_EMAIL_LIMIT = 5000;

const STARTERS: Record<"real_estate" | "construction", Record<ReviewChannel, string>> = {
  real_estate: {
    email:
      "Hi {first_name},\n\nThank you for working with Housing4All. If you were happy with how we handled things, would you take a minute to leave us a Google review? It helps other owners and investors find us.\n\n{review_link}\n\nThank you,\n{my_name}",
    text: "Hi {first_name}, it's {my_name} with Housing4All. Thanks for working with us! If you have a minute, a Google review would mean a lot: {review_link}",
  },
  construction: {
    email:
      "Hi {first_name},\n\nThank you for choosing AZH Builders. If you're happy with the work, would you take a minute to leave us a Google review? It helps other homeowners and contractors find us.\n\n{review_link}\n\nThank you,\n{my_name}",
    text: "Hi {first_name}, it's {my_name} with AZH Builders. Thanks for choosing us! If you have a minute, a Google review would mean a lot: {review_link}",
  },
};

export const REVIEW_SUBJECT: Record<"real_estate" | "construction", string> = {
  real_estate: "A quick favor: a Google review for Housing4All?",
  construction: "A quick favor: a Google review for AZH Builders?",
};

function kind(businessType: string): "real_estate" | "construction" {
  return businessType === "construction" ? "construction" : "real_estate";
}

export function reviewSubject(businessType: string): string {
  return REVIEW_SUBJECT[kind(businessType)];
}

/** The starter message for this business, filled in for one person with the review link. */
export function reviewDraft(
  businessType: string,
  channel: ReviewChannel,
  vars: MergeVars,
  reviewUrl: string,
): string {
  const filled = renderTemplate(STARTERS[kind(businessType)][channel], vars);
  return filled.replaceAll("{review_link}", reviewUrl);
}

export function reviewLimit(channel: ReviewChannel): number {
  return channel === "text" ? REVIEW_TEXT_LIMIT : REVIEW_EMAIL_LIMIT;
}

/** Opens the person's own email app with the message filled in. */
export function reviewMailto(to: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Opens the person's own texting app with the message filled in (iPhone and Android). */
export function reviewSmsLink(to: string, body: string): string {
  return `sms:${to}?&body=${encodeURIComponent(body)}`;
}

/** A Google review link the app accepts: https, no spaces, 500 characters or fewer. */
export function isReviewUrl(v: string): boolean {
  return v.length <= 500 && /^https:\/\/\S+$/.test(v);
}
