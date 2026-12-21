"use server";

import { z } from "zod";

import type { ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { finishImport, importChunk, startImport } from "@/server/actions/imports";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import { GhlClient, ghlBaseUrl, type GhlCursor } from "../client";
import { toJson } from "@/lib/db/json";

import {
  GHL_COLUMN_MAPPING,
  ghlContactKeys,
  ghlContactToRow,
  ghlNoteToActivity,
  planOpportunity,
} from "../map";
import { loadLocalStages } from "./queries";
import {
  createDealFromPlan,
  ghlClient,
  ghlFailure,
  NOT_CONNECTED,
  recordError,
  saveStageMap,
  suppressSmsDnd,
  type StepError,
} from "./shared";

const cursorSchema = z
  .object({ startAfterId: z.string().min(1).max(100), startAfter: z.number() })
  .nullable();

// ---------------------------------------------------------------------------
// Connect / disconnect
// ---------------------------------------------------------------------------
const connectSchema = z.object({
  workspaceId: z.uuid(),
  token: z.string().trim().min(10, "Paste the whole token").max(4000),
  locationId: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9_-]{5,64}$/,
      "Copy the Location ID from GoHighLevel → Settings → Business Profile",
    ),
  label: z.string().trim().max(200).optional(),
});

export type ConnectResult = { contacts: number | null; pipelines: number };

/** Test the token (contacts + opportunities scopes), then store it in Vault. */
export async function connectGhl(
  input: z.input<typeof connectSchema>,
): Promise<ActionResult<ConnectResult>> {
  const parsed = connectSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the highlighted fields",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), [i.message]]),
      ),
    };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, token, locationId, label } = parsed.data;

  const client = new GhlClient(token, locationId, fetch, ghlBaseUrl());
  let result: ConnectResult;
  try {
    const [contacts, pipelines] = await Promise.all([
      client.listContacts(null, 1),
      client.getPipelines(),
    ]);
    result = { contacts: contacts.total, pipelines: pipelines.length };
  } catch (err) {
    return ghlFailure(err);
  }

  const { error } = await ctx.supabase.rpc("ghl_save_connection", {
    p_workspace_id: workspaceId,
    p_token: token,
    p_location_id: locationId,
    p_location_name: label || "",
  });
  if (error)
    return {
      ok: false,
      error:
        error.code === "42501"
          ? "Only an owner or admin can connect GoHighLevel."
          : friendlyDbError(error),
    };
  revalidateWorkspace();
  return { ok: true, data: result };
}

export async function disconnectGhl(input: { workspaceId: string }): Promise<ActionResult> {
  const workspaceId = z.uuid().safeParse(input.workspaceId);
  if (!workspaceId.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { error } = await ctx.supabase.rpc("ghl_disconnect", { p_workspace_id: workspaceId.data });
  if (error)
    return {
      ok: false,
      error:
        error.code === "42501"
          ? "Only an owner or admin can disconnect GoHighLevel."
          : friendlyDbError(error),
    };
  revalidateWorkspace();
  return { ok: true, data: undefined };
}

// ---------------------------------------------------------------------------
// Contacts: GHL pages → the existing contact import (same dedupe + report)
// ---------------------------------------------------------------------------
export async function startGhlContactImport(input: {
  workspaceId: string;
  extraTags?: string[];
}): Promise<ActionResult<{ importId: string; total: number }>> {
  const workspaceId = z.uuid().safeParse(input.workspaceId);
  if (!workspaceId.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const client = await ghlClient(ctx, workspaceId.data);
  if (!client) return NOT_CONNECTED;
  let total: number;
  try {
    total = (await client.listContacts(null, 1)).total ?? 0;
  } catch (err) {
    await recordError(ctx, workspaceId.data, err);
    return ghlFailure(err);
  }
  if (total === 0) return { ok: false, error: "GoHighLevel has no contacts for this location." };
  const started = await startImport({
    workspaceId: workspaceId.data,
    filename: "GoHighLevel (API import)",
    mapping: GHL_COLUMN_MAPPING,
    dedupeStrategy: "update",
    totalRows: Math.min(total, 20_000),
    extraTags: (input.extraTags ?? []).slice(0, 5),
    defaultSource: "GoHighLevel",
  });
  if (!started.ok) return started;
  return { ok: true, data: { importId: started.data.importId, total } };
}

const contactStepSchema = z.object({
  workspaceId: z.uuid(),
  importId: z.uuid(),
  cursor: cursorSchema,
  rowOffset: z.number().int().min(0).max(1_000_000),
});

export type ContactStep = {
  next: GhlCursor;
  fetched: number;
  created: number;
  updated: number;
  skipped: number;
  errors: number;
  smsBlocked: number;
};

/** Import one page (100 contacts). The client loops until `next` is null, then calls finishGhlContactImport. */
export async function importGhlContactsPage(
  input: z.input<typeof contactStepSchema>,
): Promise<ActionResult<ContactStep> | StepError> {
  const parsed = contactStepSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, importId, cursor, rowOffset } = parsed.data;
  const client = await ghlClient(ctx, workspaceId);
  if (!client) return NOT_CONNECTED;

  let page;
  try {
    page = await client.listContacts(cursor);
  } catch (err) {
    await recordError(ctx, workspaceId, err);
    return ghlFailure(err);
  }
  const step: ContactStep = {
    next: page.next,
    fetched: page.items.length,
    created: 0,
    updated: 0,
    skipped: 0,
    errors: 0,
    smsBlocked: 0,
  };
  if (page.items.length === 0) return { ok: true, data: step };

  const chunk = await importChunk({
    workspaceId,
    importId,
    rows: page.items.map((c, i) => ({ row: rowOffset + i + 1, raw: ghlContactToRow(c) })),
  });
  if (!chunk.ok) return chunk;
  step.created = chunk.data.created;
  step.updated = chunk.data.updated;
  step.skipped = chunk.data.skipped;
  step.errors = chunk.data.errors.filter((e) => !e.message.startsWith("Skipped:")).length;

  // Texting turned off in GHL → the do-not-send list (survives later edits and re-imports).
  step.smsBlocked = await suppressSmsDnd(ctx, workspaceId, page.items);
  return { ok: true, data: step };
}

export async function finishGhlContactImport(input: {
  workspaceId: string;
  importId: string;
  failed?: boolean;
}): Promise<ActionResult> {
  return finishImport(input);
}

// ---------------------------------------------------------------------------
// Opportunities → deals (after contacts, so each deal links to its contact)
// ---------------------------------------------------------------------------
const oppStepSchema = z.object({
  workspaceId: z.uuid(),
  cursor: cursorSchema,
  stageMap: z
    .record(z.string().min(1).max(100), z.uuid())
    .refine((m) => Object.keys(m).length <= 500),
});

export type OpportunityStep = {
  next: GhlCursor;
  fetched: number;
  created: number;
  alreadyImported: number;
  skipped: { id: string; name: string | null; reason: string }[];
};

export async function importGhlOpportunitiesPage(
  input: z.input<typeof oppStepSchema>,
): Promise<ActionResult<OpportunityStep> | StepError> {
  const parsed = oppStepSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, cursor, stageMap } = parsed.data;
  const client = await ghlClient(ctx, workspaceId);
  if (!client) return NOT_CONNECTED;
  // The automatic import (Phase 5B) reuses the stage map chosen here.
  if (cursor === null) await saveStageMap(ctx, workspaceId, stageMap);

  let page;
  try {
    page = await client.searchOpportunities(cursor);
  } catch (err) {
    await recordError(ctx, workspaceId, err);
    return ghlFailure(err);
  }
  const step: OpportunityStep = {
    next: page.next,
    fetched: page.items.length,
    created: 0,
    alreadyImported: 0,
    skipped: [],
  };
  if (page.items.length === 0) return { ok: true, data: step };

  try {
    const local = await loadLocalStages(workspaceId, ctx.supabase);
    const ids = page.items.map((o) => o.id);
    const contactGhlIds = [
      ...new Set(page.items.map((o) => o.contactId).filter((x): x is string => Boolean(x))),
    ];
    const [{ data: links, error: linkErr }, { data: contacts, error: contactErr }] =
      await Promise.all([
        ctx.supabase
          .from("ghl_links")
          .select("ghl_id")
          .eq("workspace_id", workspaceId)
          .eq("object", "opportunity")
          .in("ghl_id", ids),
        contactGhlIds.length
          ? ctx.supabase
              .from("contacts")
              .select("id, ghl_contact_id")
              .eq("workspace_id", workspaceId)
              .is("deleted_at", null)
              .in("ghl_contact_id", contactGhlIds)
          : Promise.resolve({
              data: [] as { id: string; ghl_contact_id: string | null }[],
              error: null,
            }),
      ]);
    if (linkErr) throw linkErr;
    if (contactErr) throw contactErr;
    const done = new Set((links ?? []).map((l) => l.ghl_id));
    const contactByGhl = new Map((contacts ?? []).map((c) => [c.ghl_contact_id, c.id]));

    // New cards go to the bottom of their stage, in GHL order.
    const { data: maxRow } = await ctx.supabase
      .from("deals")
      .select("position")
      .eq("workspace_id", workspaceId)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();
    let position = (maxRow?.position ?? 0) + 1000;

    for (const o of page.items) {
      if (done.has(o.id)) {
        step.alreadyImported += 1;
        continue;
      }
      const plan = planOpportunity(o, stageMap, local);
      if (plan.action === "skip") {
        step.skipped.push({ id: o.id, name: o.name ?? null, reason: plan.reason });
        continue;
      }
      const made = await createDealFromPlan(ctx, workspaceId, o.id, plan, {
        contactId: plan.contactGhlId ? (contactByGhl.get(plan.contactGhlId) ?? null) : null,
        position,
      });
      if (!made.ok) {
        step.skipped.push({ id: o.id, name: o.name ?? null, reason: made.error });
        continue;
      }
      position += 1000;
      step.created += 1;
    }
  } catch (err) {
    return { ok: false, error: friendlyDbError(err as { code?: string; message?: string }) };
  }

  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "ghl.opportunities_imported",
    entityType: "integration",
    diff: {
      fetched: step.fetched,
      created: step.created,
      already: step.alreadyImported,
      skipped: step.skipped.length,
    },
  });
  if (step.created) revalidateWorkspace();
  return { ok: true, data: step };
}

// ---------------------------------------------------------------------------
// Notes → contact timelines (after contacts; safe to re-run: each GHL note once)
// ---------------------------------------------------------------------------
const notesStepSchema = z.object({ workspaceId: z.uuid(), cursor: cursorSchema });

export type NotesStep = {
  next: GhlCursor;
  contacts: number;
  matched: number;
  added: number;
  already: number;
};

/**
 * One page of GHL contacts (25): find each one here (GHL id, then email/phone), read its
 * notes from GHL and add the new ones to that contact's timeline as notes. The client
 * loops until `next` is null. GHL notes already imported are skipped by their id.
 */
export async function importGhlNotesPage(
  input: z.input<typeof notesStepSchema>,
): Promise<ActionResult<NotesStep> | StepError> {
  const parsed = notesStepSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, cursor } = parsed.data;
  const client = await ghlClient(ctx, workspaceId);
  if (!client) return NOT_CONNECTED;

  let page;
  try {
    page = await client.listContacts(cursor, 25);
  } catch (err) {
    await recordError(ctx, workspaceId, err);
    return ghlFailure(err);
  }
  const step: NotesStep = {
    next: page.next,
    contacts: page.items.length,
    matched: 0,
    added: 0,
    already: 0,
  };
  if (page.items.length === 0) return { ok: true, data: step };

  // Local contacts for this page: by GHL id first, then by email / phone.
  const ids = page.items.map((c) => c.id);
  const keys = page.items.map(ghlContactKeys);
  const emails = [...new Set(keys.flatMap((k) => k.emails))];
  const phones = [...new Set(keys.flatMap((k) => k.phones))];
  const select = "id, ghl_contact_id, email_keys, phone_keys";
  const queries = [
    ctx.supabase
      .from("contacts")
      .select(select)
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .in("ghl_contact_id", ids),
    emails.length
      ? ctx.supabase
          .from("contacts")
          .select(select)
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .overlaps("email_keys", emails)
      : null,
    phones.length
      ? ctx.supabase
          .from("contacts")
          .select(select)
          .eq("workspace_id", workspaceId)
          .is("deleted_at", null)
          .overlaps("phone_keys", phones)
      : null,
  ];
  const local: {
    id: string;
    ghl_contact_id: string | null;
    email_keys: string[];
    phone_keys: string[];
  }[] = [];
  for (const q of queries) {
    if (!q) continue;
    const { data, error } = await q;
    if (error) return { ok: false, error: friendlyDbError(error) };
    local.push(...(data ?? []));
  }
  const match = (i: number) => {
    const c = page.items[i];
    const k = keys[i];
    return (
      local.find((l) => l.ghl_contact_id === c.id) ??
      local.find((l) => l.email_keys.some((e) => k.emails.includes(e))) ??
      local.find((l) => l.phone_keys.some((p) => k.phones.includes(p))) ??
      null
    );
  };

  const toAdd: { contactId: string; ghlNoteId: string; body: string; occurredAt: string | null }[] =
    [];
  for (let i = 0; i < page.items.length; i++) {
    const target = match(i);
    if (!target) continue;
    step.matched += 1;
    let notes;
    try {
      notes = await client.listContactNotes(page.items[i].id);
    } catch (err) {
      await recordError(ctx, workspaceId, err);
      // Notes added for earlier contacts on this page are kept; this page is retried.
      if (toAdd.length) await insertNotes(ctx, workspaceId, toAdd, step);
      const f = ghlFailure(err);
      return {
        ...f,
        error: `${f.error} (${step.added} notes added so far; it continues from here.)`,
      };
    }
    for (const n of notes) {
      const a = ghlNoteToActivity(n);
      if (a) toAdd.push({ contactId: target.id, ghlNoteId: n.id, ...a });
    }
  }
  const err = await insertNotes(ctx, workspaceId, toAdd, step);
  if (err) return { ok: false, error: err };
  return { ok: true, data: step };
}

async function insertNotes(
  ctx: NonNullable<Awaited<ReturnType<typeof actionContext>>>,
  workspaceId: string,
  notes: { contactId: string; ghlNoteId: string; body: string; occurredAt: string | null }[],
  step: NotesStep,
): Promise<string | null> {
  if (notes.length === 0) return null;
  const ghlIds = [...new Set(notes.map((n) => n.ghlNoteId))];
  const { data: existing, error: eErr } = await ctx.supabase
    .from("activities")
    .select("metadata")
    .eq("workspace_id", workspaceId)
    .eq("type", "note")
    .in("metadata->>ghl_note_id", ghlIds);
  if (eErr) return friendlyDbError(eErr);
  const have = new Set(
    (existing ?? []).map((r) => (r.metadata as { ghl_note_id?: string } | null)?.ghl_note_id),
  );
  const fresh = notes.filter(
    (n, i) => !have.has(n.ghlNoteId) && notes.findIndex((m) => m.ghlNoteId === n.ghlNoteId) === i,
  );
  step.already += notes.length - fresh.length;
  if (fresh.length === 0) return null;
  const { error } = await ctx.supabase.from("activities").insert(
    fresh.map((n) => ({
      workspace_id: workspaceId,
      type: "note" as const,
      subject_type: "contact" as const,
      subject_id: n.contactId,
      body: n.body,
      ...(n.occurredAt ? { occurred_at: n.occurredAt } : {}),
      metadata: toJson({ source: "ghl", ghl_note_id: n.ghlNoteId }),
      created_by: ctx.user.id,
    })),
  );
  if (error) return error.code === "42501" ? "Viewers can't import notes." : friendlyDbError(error);
  step.added += fresh.length;
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: "ghl.notes_imported",
    entityType: "ghl",
    diff: { count: fresh.length },
  });
  return null;
}
