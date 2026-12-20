"use server";

import { z } from "zod";

import { zodFieldErrors, type ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import { alertEmailConfig } from "../../alerts/email";
import { cleanFields, parsePartial } from "../../email/parse";
import { listingFieldsSchema } from "../../listing/schema";
import { ingestAndScore, itemFromFields } from "../../pipeline/pipeline";
import { siteUrl } from "../config";
import { sessionStore, StoreError } from "../stores";

const schema = z.object({
  workspaceId: z.uuid(),
  workspaceSlug: z.string().max(60),
  emailId: z.uuid(),
  address: z.string().max(300),
  city: z.string().max(100).optional(),
  zip: z.string().max(10).optional(),
});

/** The identity fields the person types; everything else comes from the email. */
const TYPED = ["address", "city", "zip", "state"] as const;

/**
 * "Add this listing" for an email that left the street address out (ADR-051).
 *
 * Two writes, so every value keeps its true source:
 *   1. the address the person typed (and city / ZIP), as a manual entry: "Entered by <you>";
 *   2. the email's other facts onto that listing, sourced to the email ("Crexi alert")
 *      and linked to it, then scored against the buy box.
 * The email is then marked as having produced one listing.
 */
export async function addListingFromEmail(
  input: z.input<typeof schema>,
): Promise<ActionResult<{ id: string }>> {
  const env = schema.safeParse(input);
  if (!env.success) return { ok: false, error: "Invalid request" };
  const { workspaceId, workspaceSlug, emailId } = env.data;

  // Validate what the person typed on its own first, so errors point at their fields.
  const typed = listingFieldsSchema
    .pick({ address: true, city: true, zip: true, state: true })
    .safeParse({ address: env.data.address, city: env.data.city, zip: env.data.zip });
  if (!typed.success)
    return {
      ok: false,
      error: "Check the highlighted fields",
      fieldErrors: zodFieldErrors(typed.error),
    };

  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;

  const { data: email, error: emailError } = await ctx.supabase
    .from("h4a_inbound_emails")
    .select("id, channel, from_address, subject, text_body, html_body, received_at, parse_notes")
    .eq("workspace_id", workspaceId)
    .eq("id", emailId)
    .maybeSingle();
  if (emailError) return { ok: false, error: friendlyDbError(emailError) };
  if (!email) return { ok: false, error: "That email wasn't found." };

  const partial = parsePartial({
    from: email.from_address,
    subject: email.subject,
    text: email.text_body,
    html: email.html_body,
    receivedAt: email.received_at,
  });
  if (!partial) return { ok: false, error: "This email has no listing details to add." };

  // The email's facts, checked with the typed address in place (an unreadable value is dropped).
  const { fields: merged } = cleanFields({ ...partial.fields, ...typed.data });
  if (!merged) return { ok: false, error: "Check the street address." };
  const fromEmail = Object.fromEntries(
    Object.entries(merged).filter(([k]) => !(TYPED as readonly string[]).includes(k)),
  );
  const label = email.channel === "paste" ? `${partial.sourceLabel} (pasted)` : partial.sourceLabel;
  const site = siteUrl();

  try {
    // 1. The typed address: a manual entry (dedupe applies, so a known building is reused).
    const first = await sessionStore(ctx.supabase, workspaceId).ingest([
      itemFromFields(typed.data, "manual", { label: "Entered by" }),
    ]);
    const created = first.results[0];
    if (!created) return { ok: false, error: "Nothing was saved." };
    if (created.action === "error")
      return { ok: false, error: friendlyDbError({ code: created.code, message: created.error }) };
    const listingId = created.listing_id;

    // 2. The email's facts onto that listing, sourced and linked to the email, then scored.
    const store = sessionStore(ctx.supabase, workspaceId, emailId);
    const out = await ingestAndScore(
      store,
      [
        itemFromFields(
          fromEmail,
          "paste",
          { label, url: null, fetched_at: email.received_at },
          { listingId },
        ),
      ],
      alertEmailConfig(),
      site ? `${site}/w/${workspaceSlug}` : null,
    );
    const r = out.results[0];
    if (r?.action === "error")
      return { ok: false, error: friendlyDbError({ code: r.code, message: r.error }) };

    const notes = Array.isArray(email.parse_notes) ? (email.parse_notes as string[]) : [];
    await store.updateEmail({
      parse_status: "parsed",
      listing_count: 1,
      parse_notes: [
        ...notes,
        "Added to Deal Finder by hand: the street address was typed in, the rest came from this email.",
      ].slice(0, 50),
      error: null,
    });

    await writeAudit(ctx.supabase, {
      workspaceId,
      actorId: ctx.user.id,
      action: created.action === "created" ? "listing.create" : "listing.update",
      entityType: "listing",
      entityId: listingId,
      diff: { origin: "email_completed", email_id: emailId, typed: typed.data },
    });
    revalidateWorkspace();
    return { ok: true, data: { id: listingId } };
  } catch (e) {
    if (e instanceof StoreError)
      return { ok: false, error: friendlyDbError({ code: e.code, message: e.message }) };
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}
