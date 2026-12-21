import { z } from "zod";

import { CONTACT_ROLE_VALUES } from "@/lib/constants";
import { optionalText, requiredText } from "@/lib/validation/common";

export const TIME_ZONES = [
  { value: "America/Los_Angeles", label: "Pacific" },
  { value: "America/Phoenix", label: "Arizona" },
  { value: "America/Denver", label: "Mountain" },
  { value: "America/Chicago", label: "Central" },
  { value: "America/New_York", label: "Eastern" },
  { value: "America/Anchorage", label: "Alaska" },
  { value: "Pacific/Honolulu", label: "Hawaii" },
] as const;

const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .nullish()
  .transform((v) => (v ? v.toLowerCase() : null))
  .refine((v) => v === null || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v), "Enter a valid email");

const hour = (min: number, max: number) =>
  z.coerce.number({ error: "Pick an hour" }).int().min(min).max(max);

/** Settings → Outreach. Texting hours can be narrowed, never widened past 8am–9pm. */
export const outreachSettingsSchema = z
  .object({
    sender_name: optionalText(120),
    from_email: optionalEmail,
    reply_to: optionalEmail,
    mailing_address: optionalText(500).refine(
      (v) => v === null || v.length >= 5,
      "Enter the full mailing address",
    ),
    time_zone: z.enum(TIME_ZONES.map((t) => t.value) as [string, ...string[]]),
    sms_send_from: hour(8, 20),
    sms_send_until: hour(9, 21),
    // Google review link (ADR-066): https only, as the database checks.
    google_review_url: z
      .string()
      .trim()
      .max(500, "Must be 500 characters or fewer")
      .nullish()
      .transform((v) => v || null)
      .refine((v) => v === null || /^https:\/\/\S+$/.test(v), "Paste the full https:// link")
      .optional(),
  })
  .refine((v) => v.sms_send_from < v.sms_send_until, {
    path: ["sms_send_until"],
    message: "Must be later than the start hour",
  });
export type OutreachSettingsInput = z.input<typeof outreachSettingsSchema>;

const tagList = z
  .array(z.string().trim().min(1).max(60))
  .max(20)
  .default([])
  .transform((tags) => [...new Set(tags.map((t) => t.toLowerCase()))]);

export const audienceSchema = z.object({
  /** Contacts with ANY of these tags (empty = no tag filter). */
  tags: tagList,
  /** Contacts with ANY of these roles (empty = no role filter). */
  roles: z.array(z.enum(CONTACT_ROLE_VALUES)).max(CONTACT_ROLE_VALUES.length).default([]),
  /** Only contacts who are active Housing4All Network members (Phase 6). */
  network: z.boolean().default(false),
});
export type Audience = z.output<typeof audienceSchema>;

export function parseAudience(raw: unknown): Audience {
  const r = audienceSchema.safeParse(raw ?? {});
  return r.success ? r.data : { tags: [], roles: [], network: false };
}

export const newsletterSchema = z
  .object({
    subject: requiredText(200, "Add a subject line"),
    preheader: optionalText(200),
    body: z.string().max(50000, "Keep it under 50,000 characters").default(""),
    // Optional Spanish version (ADR-045): a subject and a body, or neither.
    subjectEs: optionalText(200),
    preheaderEs: optionalText(200),
    bodyEs: optionalText(50000),
    audience: audienceSchema,
  })
  .superRefine((v, ctx) => {
    if (v.bodyEs && !v.subjectEs)
      ctx.addIssue({ code: "custom", path: ["subjectEs"], message: "Add a Spanish subject line" });
    if (v.subjectEs && !v.bodyEs)
      ctx.addIssue({ code: "custom", path: ["bodyEs"], message: "Write the Spanish version" });
    if (v.preheaderEs && !v.bodyEs)
      ctx.addIssue({ code: "custom", path: ["bodyEs"], message: "Write the Spanish version" });
  });
export type NewsletterInput = z.input<typeof newsletterSchema>;

export const suppressionSchema = z.object({
  channel: z.enum(["email", "sms"]),
  value: requiredText(254, "Enter an email or phone number"),
  note: optionalText(500),
});
