/**
 * LinkedIn drafts (ADR-061). The app never logs in to or reads LinkedIn: it writes the
 * message, copies it, and opens LinkedIn's own people search in a new tab. A person sends it.
 */
import type { MergeVars } from "./sequences";

export type LinkedInKind = "connect" | "message";

/** LinkedIn's limits: a connection-request note is 300 characters; a message 8,000. */
export const LINKEDIN_LIMIT: Record<LinkedInKind, number> = { connect: 300, message: 8000 };

export const LINKEDIN_KIND_LABEL: Record<LinkedInKind, string> = {
  connect: "Connection note",
  message: "Message",
};

const STARTERS: Record<"real_estate" | "construction", Record<LinkedInKind, string>> = {
  real_estate: {
    connect:
      "Hi {first_name}, I'm {my_name} with Housing4All in San Diego. We work with multifamily owners and investors, and I'd like to connect.",
    message:
      "Hi {first_name},\n\nI'm {my_name} with Housing4All, a San Diego brokerage focused on multifamily (duplexes up to 500 units). If you've ever thought about selling, buying or refinancing a building, I'd be glad to share what similar properties are trading for.\n\nWould a short call next week work?\n\n{my_name}",
  },
  construction: {
    connect:
      "Hi {first_name}, I'm {my_name} with AZH Builders, a San Diego general contractor (framing, drywall, ADUs, tenant improvements). I'd like to connect.",
    message:
      "Hi {first_name},\n\nI'm {my_name} with AZH Builders. We handle framing, drywall, painting, ADUs and tenant improvements across San Diego County, for GCs, owners and investors.\n\nIf you have a project coming up, I'd be glad to put together an estimate.\n\n{my_name}",
  },
};

export function linkedInStarter(businessType: string, kind: LinkedInKind): string {
  return STARTERS[businessType === "construction" ? "construction" : "real_estate"][kind];
}

/** LinkedIn's own people search for this person (no scraping: it just opens the page). */
export function linkedInSearchUrl(vars: Pick<MergeVars, "full_name" | "company">): string {
  const q = [vars.full_name, vars.company]
    .map((v) => v?.trim())
    .filter(Boolean)
    .join(" ");
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(q)}`;
}

export function overLimit(text: string, kind: LinkedInKind): number {
  return Math.max(0, text.length - LINKEDIN_LIMIT[kind]);
}
