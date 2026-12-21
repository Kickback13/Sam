"use server";

import { z } from "zod";

import type { ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN } from "@/server/action-context";
import { writeAudit } from "@/server/audit";

import { type LetterContact, MAX_LETTERS, renderLettersDocument } from "../letters";
import {
  createLobLetter,
  lobLetterRequest,
  lobRecipient,
  lobSender,
  MailVendorError,
  mailVendorConfig,
} from "../mail-vendor";
import { audienceSchema } from "../schema";
import { getOutreachSettings } from "./queries";

const schema = z.object({
  workspaceId: z.uuid(),
  kind: z.enum(["letters", "labels"]),
  count: z.number().int().min(1).max(MAX_LETTERS),
  audience: audienceSchema,
});

/** Record that someone printed letters or labels (who, how many, for which audience). */
export async function recordLetterPrint(input: z.input<typeof schema>): Promise<ActionResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, kind, count, audience } = parsed.data;
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: kind === "letters" ? "letters.printed" : "letters.labels_printed",
    entityType: "letters",
    diff: { count, audience },
  });
  return { ok: true, data: undefined };
}

const proofSchema = z.object({
  workspaceId: z.uuid(),
  contactId: z.uuid(),
  title: z.string().trim().max(200),
  body: z.string().trim().min(1, "Write the letter first.").max(20_000),
  signOff: z.string().max(500),
});

export type MailProof = { url: string | null; id: string };

/**
 * One free proof from Lob's TEST mode (ADR-071): Lob renders the letter to a PDF and nothing is
 * printed, mailed or charged. Owners and admins only. Refused unless LOB_API_KEY is a test key.
 */
export async function makeMailProof(
  input: z.input<typeof proofSchema>,
): Promise<ActionResult<MailProof>> {
  const parsed = proofSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid request" };
  const cfg = mailVendorConfig();
  if (cfg.mode !== "test")
    return {
      ok: false,
      error: "Proofs need a Lob test key (LOB_API_KEY starting with test_).",
    };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, contactId, title, body, signOff } = parsed.data;
  const sb = ctx.supabase;

  const [{ data: member }, { data: c }, settings] = await Promise.all([
    sb
      .from("workspace_members")
      .select("role")
      .eq("workspace_id", workspaceId)
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
    sb
      .from("contacts")
      .select(
        "id, full_name, first_name, last_name, address, city, state, zip, dnc, tags, roles, company:companies!contacts_workspace_id_company_id_fkey(name)",
      )
      .eq("workspace_id", workspaceId)
      .eq("id", contactId)
      .is("deleted_at", null)
      .maybeSingle(),
    getOutreachSettings(workspaceId, sb),
  ]);
  if (!member || !["owner", "admin"].includes(member.role))
    return { ok: false, error: "Only owners and admins can make mail proofs." };
  if (!c) return { ok: false, error: "Contact not found." };
  if (c.dnc) return { ok: false, error: "This person is marked do-not-contact." };

  const contact: LetterContact = {
    id: c.id,
    name: c.full_name ?? "(no name)",
    firstName: c.first_name,
    lastName: c.last_name,
    company: c.company?.name ?? null,
    address: c.address,
    city: c.city,
    state: c.state,
    zip: c.zip,
    dnc: c.dnc,
    tags: c.tags,
    roles: c.roles,
  };
  const to = lobRecipient(contact);
  if (!to)
    return {
      ok: false,
      error: "Lob needs a street, city, 2-letter state and ZIP for this person.",
    };
  const from = lobSender(settings.senderName, settings.mailingAddress);
  if (!from)
    return {
      ok: false,
      error:
        'Set the return address in Outreach settings as "street, city, ST ZIP" (e.g. 3683 University Ave, San Diego, CA 92104).',
    };
  const html = renderLettersDocument({
    title: title || "Letter",
    body,
    signOff,
    senderName: settings.senderName,
    returnAddress: settings.mailingAddress,
    date: new Date().toLocaleDateString("en-US", {
      year: "numeric",
      month: "long",
      day: "numeric",
      timeZone: "America/Los_Angeles",
    }),
    recipients: [contact],
  });

  try {
    const letter = await createLobLetter(
      cfg,
      lobLetterRequest(`Proof: ${title || "Letter"}`, to, from, html),
    );
    await writeAudit(sb, {
      workspaceId,
      actorId: ctx.user.id,
      action: "letters.mail_proof",
      entityType: "contact",
      entityId: contactId,
      diff: { vendor: "lob", mode: "test", letter_id: letter.id },
    });
    return { ok: true, data: { url: letter.url, id: letter.id } };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof MailVendorError ? err.message : "Lob couldn't make the proof.",
    };
  }
}
