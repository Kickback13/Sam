import { z } from "zod";

/**
 * Web forms that replace the GoHighLevel forms (ADR-065).
 * Housing4All workspaces get the seller lead form; AZH workspaces get the job application.
 */
export type WebFormKind = "seller" | "job_application";

export const WEB_FORM_LABEL: Record<WebFormKind, string> = {
  seller: "Seller lead form",
  job_application: "Job application",
};

export const TIMELINES = [
  { value: "asap", label: "As soon as possible" },
  { value: "3_months", label: "Within 3 months" },
  { value: "6_months", label: "Within 6 months" },
  { value: "12_months", label: "Within 12 months" },
  { value: "exploring", label: "Just exploring" },
] as const;
export type Timeline = (typeof TIMELINES)[number]["value"];

export const SUBMISSION_STATUSES = ["new", "reviewed", "archived"] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || null);

const optionalInt = (min: number, max: number, message: string) =>
  z
    .union([z.string(), z.number()])
    .optional()
    .transform((v, ctx) => {
      if (v === undefined || v === "") return null;
      const n = typeof v === "number" ? v : Number(v);
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return n;
    });

const base = {
  slug: z.string().regex(SLUG_RE).max(60),
  name: z.string().trim().min(1, "Enter your name").max(120, "Enter your name"),
  phone: z
    .string()
    .trim()
    .max(40, "Enter a valid US phone number")
    .refine((v) => /^\+?1?\D*[2-9]\d{2}\D*\d{3}\D*\d{4}$/.test(v), "Enter a valid US phone number"),
  email: z
    .string()
    .trim()
    .max(254)
    .optional()
    .transform((v) => v || null)
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address"),
  message: optionalText(2000),
  pageUrl: optionalText(500),
  /** Honeypot: people never see it, so anything typed here means a bot. */
  website: z.string().max(200).optional(),
};

export const sellerFormSchema = z.object({
  ...base,
  form: z.literal("seller"),
  propertyAddress: z
    .string()
    .trim()
    .min(3, "Enter the property address")
    .max(300, "Enter the property address"),
  units: optionalInt(1, 10000, "Enter the number of units"),
  timeline: z
    .enum(TIMELINES.map((t) => t.value) as [Timeline, ...Timeline[]])
    .optional()
    .or(z.literal("").transform(() => undefined)),
  smsConsent: z.boolean().default(false),
});

export const jobFormSchema = z.object({
  ...base,
  form: z.literal("job_application"),
  position: z.string().trim().min(1, "Choose a position from the list").max(60),
  experienceYears: optionalInt(0, 60, "Enter years of experience (0–60)"),
});

export const publicWebFormSchema = z.discriminatedUnion("form", [sellerFormSchema, jobFormSchema]);
export type PublicWebFormInput = z.input<typeof publicWebFormSchema>;

/** The exact opt-in sentence. Built on the server from the business name, never taken from the browser. */
export function sellerConsentText(business: string): string {
  const name = business.trim() || "This business";
  return `Yes, ${name} may send me text messages at the phone number above about selling my property, including follow-ups. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help. Consent is not required to submit this form.`;
}

export const webFormSettingsSchema = z.object({
  workspaceId: z.uuid(),
  enabled: z.boolean(),
  intro: z
    .string()
    .trim()
    .max(1000, "Keep the intro under 1,000 characters")
    .transform((v) => v || null),
  /** One position per line (job application only). */
  positions: z
    .string()
    .transform((v) => [
      ...new Set(
        v
          .split("\n")
          .map((p) => p.trim())
          .filter(Boolean),
      ),
    ])
    .pipe(
      z
        .array(z.string().max(60, "Keep each position under 60 characters"))
        .min(1, "List at least one position")
        .max(30, "List at most 30 positions"),
    ),
});

export function webFormPath(slug: string, embed = false): string {
  return `/f/${slug}${embed ? "/embed" : ""}`;
}

/** Paste-in code for the business's own website (an iframe of the embed page). */
export function embedSnippet(origin: string, slug: string, kind: WebFormKind): string {
  const title = kind === "seller" ? "Sell your property" : "Apply for a job";
  const height = kind === "seller" ? 980 : 900;
  return `<iframe src="${origin}${webFormPath(slug, true)}" title="${title}" style="width:100%;max-width:640px;height:${height}px;border:0" loading="lazy"></iframe>`;
}

/** Messages the database returns that are safe to show the person filling in the form. */
export const SAFE_DB_CODES = ["22023", "PT404", "PT429"];
