import "server-only";

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

import { AI_MODEL } from "@/features/h4a/ai/summary";

import {
  TEMPLATE_BODY_LIMIT,
  TEMPLATE_CHANNEL_LABEL,
  tokenDiff,
  type TemplateChannel,
} from "./templates";

/**
 * "AI improve" for outreach templates (ADR-062). Connected only when ANTHROPIC_API_KEY
 * is set on Sam's Anthropic account. The model sees the template wording only (with
 * its {merge_fields}), never contact data. The person reviews the suggestion and
 * decides whether to use it; nothing is saved or sent by this call.
 */
export const AI_IMPROVE_NOT_CONNECTED =
  "AI improve isn't connected yet. It needs an Anthropic API key on Sam's account (ANTHROPIC_API_KEY).";

export function aiImproveAdapter() {
  return { name: "Claude (Anthropic)", connected: Boolean(process.env.ANTHROPIC_API_KEY) };
}

export type ImproveResult =
  | { status: "ok"; subject: string | null; body: string; notes: string; model: string }
  | { status: "not_connected"; message: string }
  | { status: "refused" | "error"; message: string };

const outputSchema = z.object({
  subject: z
    .string()
    .nullable()
    .describe("Improved subject line for email; null for other channels."),
  body: z.string().describe("The improved message, ready to paste in."),
  notes: z.string().describe("One or two short sentences on what changed and why."),
});

const SYSTEM = `You improve outreach message templates for a San Diego real-estate brokerage (Housing4All) and a general contractor (AZH Builders).

You get one template: its channel, an optional subject, the body, and sometimes a request from the person.

Rules:
- Keep every merge field exactly as written, with the braces: {first_name}, {last_name}, {full_name}, {company}, {my_name}. Don't add merge fields that aren't in the original, and don't remove any.
- Keep the meaning and the facts. Never add prices, numbers, statistics, promises, deadlines or claims that aren't in the original.
- Write in the same language as the original (Spanish stays Spanish).
- Clear, warm and professional; plain words; no hype, no exclamation-mark pileups, no emojis unless the original has them.
- Fit the channel: a text is short and conversational; a LinkedIn connection note is brief; a letter is a letter; an email has a short, specific subject.
- Don't add opt-out lines, signatures or legal footers; the app adds those where needed.
- Follow the person's request when there is one, within these rules.`;

export async function improveTemplate(input: {
  channel: TemplateChannel;
  subject: string | null;
  body: string;
  request: string | null;
}): Promise<ImproveResult> {
  if (!aiImproveAdapter().connected)
    return { status: "not_connected", message: AI_IMPROVE_NOT_CONNECTED };
  const limit = TEMPLATE_BODY_LIMIT[input.channel];
  const prompt = [
    `Channel: ${TEMPLATE_CHANNEL_LABEL[input.channel]} (at most ${limit.toLocaleString("en-US")} characters)`,
    input.channel === "email" ? `Subject: ${input.subject ?? "(none)"}` : null,
    input.request ? `Request: ${input.request}` : null,
    `Body:\n${input.body}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const client = new Anthropic();
    const response = await client.beta.messages.parse({
      model: AI_MODEL,
      max_tokens: 16000,
      // Server-side fallback if the request is ever declined by a safety classifier.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: betaZodOutputFormat(outputSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content: prompt }],
    });
    if (response.stop_reason === "refusal")
      return {
        status: "refused",
        message: "The AI declined to rewrite this. Nothing was changed.",
      };
    const parsed = response.parsed_output;
    if (!parsed)
      return { status: "error", message: "The AI response couldn't be read. Try again." };
    const body = parsed.body.trim();
    if (!body || body.length > limit)
      return { status: "error", message: "The suggestion didn't fit this channel. Try again." };
    const { missing, added } = tokenDiff(
      `${input.subject ?? ""}\n${input.body}`,
      `${parsed.subject ?? ""}\n${body}`,
    );
    if (missing.length || added.length)
      return {
        status: "error",
        message: `The suggestion changed the merge fields (${[...missing, ...added].join(" ")}), so it isn't shown. Try again.`,
      };
    return {
      status: "ok",
      subject: input.channel === "email" ? parsed.subject?.trim().slice(0, 200) || null : null,
      body,
      notes: parsed.notes.trim(),
      model: response.model,
    };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError)
      return {
        status: "error",
        message: "The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.",
      };
    if (e instanceof Anthropic.RateLimitError)
      return { status: "error", message: "The AI is busy right now. Try again in a minute." };
    if (e instanceof Anthropic.APIError) {
      console.error("ai improve failed", { status: e.status, message: e.message });
      return { status: "error", message: "AI improve failed. Try again." };
    }
    console.error("ai improve failed", e);
    return { status: "error", message: "AI improve failed. Try again." };
  }
}
