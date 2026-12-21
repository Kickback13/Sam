/**
 * Outreach templates library (ADR-062). Pure: channels, limits, validation and the
 * merge-field check used on AI rewrites. Templates are wording only; nothing sends.
 */
import { z } from "zod";

export const TEMPLATE_CHANNELS = ["email", "sms", "letter", "linkedin"] as const;
export type TemplateChannel = (typeof TEMPLATE_CHANNELS)[number];

export const TEMPLATE_CHANNEL_LABEL: Record<TemplateChannel, string> = {
  email: "Email",
  sms: "Text",
  letter: "Letter",
  linkedin: "LinkedIn",
};

/** Body limits per channel (match the database checks). */
export const TEMPLATE_BODY_LIMIT: Record<TemplateChannel, number> = {
  email: 20000,
  sms: 1600,
  letter: 20000,
  linkedin: 8000,
};

export type OutreachTemplate = {
  id: string;
  name: string;
  channel: TemplateChannel;
  subject: string | null;
  body: string;
  archivedAt: string | null;
  updatedAt: string;
};

export const templateInputSchema = z
  .object({
    name: z.string().trim().min(1, "Give it a name").max(120, "Must be 120 characters or fewer"),
    channel: z.enum(TEMPLATE_CHANNELS),
    subject: z
      .string()
      .trim()
      .max(200, "Must be 200 characters or fewer")
      .nullish()
      .transform((v) => v || null),
    body: z.string().trim().min(1, "Write the message"),
  })
  .superRefine((v, ctx) => {
    const limit = TEMPLATE_BODY_LIMIT[v.channel];
    if (v.body.length > limit)
      ctx.addIssue({
        code: "custom",
        path: ["body"],
        message: `${TEMPLATE_CHANNEL_LABEL[v.channel]} templates are limited to ${limit.toLocaleString("en-US")} characters`,
      });
  })
  .transform((v) => ({ ...v, subject: v.channel === "email" ? v.subject : null }));

export type TemplateInput = z.output<typeof templateInputSchema>;

/** Every {token} in a text, in order (any word inside braces, known or not). */
export function tokensIn(text: string): string[] {
  return [...text.matchAll(/\{[a-z_]+\}/gi)].map((m) => m[0]);
}

/**
 * Merge fields the rewrite dropped or invented, compared as sets. An AI rewrite is
 * only offered when both lists are empty, so a {first_name} is never lost or made up.
 */
export function tokenDiff(
  original: string,
  rewrite: string,
): { missing: string[]; added: string[] } {
  const a = new Set(tokensIn(original));
  const b = new Set(tokensIn(rewrite));
  return { missing: [...a].filter((t) => !b.has(t)), added: [...b].filter((t) => !a.has(t)) };
}

/** Templates for one channel, active ones only, by name. */
export function templatesFor(
  templates: OutreachTemplate[],
  channel: TemplateChannel,
): OutreachTemplate[] {
  return templates
    .filter((t) => t.channel === channel && !t.archivedAt)
    .sort((x, y) => x.name.localeCompare(y.name));
}

/** Active templates for a channel whose wording fits a box of `maxBody` characters. */
export function templatesFitting(
  templates: OutreachTemplate[],
  channel: TemplateChannel,
  maxBody: number,
): OutreachTemplate[] {
  return templatesFor(templates, channel).filter((t) => t.body.length <= maxBody);
}

/**
 * Templates with no merge fields at all, for messages that are the same for everyone
 * (newsletters): a {first_name} there would go out as written.
 */
export function templatesWithoutFields(templates: OutreachTemplate[]): OutreachTemplate[] {
  return templates.filter((t) => tokensIn(`${t.subject ?? ""} ${t.body}`).length === 0);
}
