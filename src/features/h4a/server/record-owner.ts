"use server";

import { z } from "zod";

import { toJson } from "@/lib/db/json";
import { parseFieldSources, type FieldSources } from "@/lib/field-sources";
import type { ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import { ilikeExact, recordOwner } from "../owners/record-owner";
import { propertiesWithRecordAndNoOwner } from "./record-owner-queries";
import { RENTCAST_SOURCE, type RentCastProperty } from "../property-data/rentcast";

const schema = z.object({ workspaceId: z.uuid(), propertyId: z.uuid() });

export type LinkOwnerResult = {
  kind: "contact" | "company";
  id: string;
  name: string;
  created: boolean;
};

/**
 * ADR-073: link the owner of record (from the latest saved RentCast property record) to the
 * property as a person in People or an entity in Companies. Reuses a contact/company with the
 * same name; never overwrites an owner that's already set; sends nothing to anyone.
 */
export async function linkRecordOwner(
  input: z.input<typeof schema>,
): Promise<ActionResult<LinkOwnerResult>> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const r = await linkOne(ctx, parsed.data.workspaceId, parsed.data.propertyId);
  if (r.ok) revalidateWorkspace();
  return r;
}

type Ctx = NonNullable<Awaited<ReturnType<typeof actionContext>>>;

async function linkOne(
  ctx: Ctx,
  workspaceId: string,
  propertyId: string,
): Promise<ActionResult<LinkOwnerResult>> {
  const db = ctx.supabase;

  const { data: property, error: propError } = await db
    .from("properties")
    .select("id, owner_contact_id, owner_company_id, field_sources")
    .eq("workspace_id", workspaceId)
    .eq("id", propertyId)
    .is("deleted_at", null)
    .maybeSingle();
  if (propError) return { ok: false, error: friendlyDbError(propError) };
  if (!property) return { ok: false, error: "Property not found." };
  if (property.owner_contact_id || property.owner_company_id)
    return { ok: false, error: "This property already has an owner linked." };

  const { data: pull, error: pullError } = await db
    .from("property_data_pulls")
    .select("id, payload, fetched_at")
    .eq("workspace_id", workspaceId)
    .eq("property_id", propertyId)
    .eq("kind", "record")
    .eq("status", "found")
    .order("fetched_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (pullError) return { ok: false, error: friendlyDbError(pullError) };
  const found = pull ? recordOwner((pull.payload ?? {}) as RentCastProperty) : null;
  if (!pull || !found) return { ok: false, error: "The property record doesn't name an owner." };

  const { owner, others, mailing } = found;
  const fetchedDay = pull.fetched_at.slice(0, 10);
  const note = [
    `Owner of record per the ${RENTCAST_SOURCE} property record (county assessor data) fetched ${fetchedDay}.`,
    others.length ? `Also on title: ${others.join(", ")}.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  let result: LinkOwnerResult;
  if (owner.kind === "person") {
    const { data: existing, error } = await db
      .from("contacts")
      .select("id, full_name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .ilike("full_name", ilikeExact(owner.name))
      .limit(1)
      .maybeSingle();
    if (error) return { ok: false, error: friendlyDbError(error) };
    if (existing) {
      result = {
        kind: "contact",
        id: existing.id,
        name: existing.full_name ?? owner.name,
        created: false,
      };
    } else {
      const { data, error: insertError } = await db
        .from("contacts")
        .insert({
          workspace_id: workspaceId,
          first_name: owner.firstName,
          last_name: owner.lastName,
          roles: ["owner"],
          ...mailing,
          source: `${RENTCAST_SOURCE} property record`,
          notes: note,
        })
        .select("id")
        .single();
      if (insertError) return { ok: false, error: friendlyDbError(insertError) };
      result = { kind: "contact", id: data.id, name: owner.name, created: true };
    }
  } else {
    const { data: existing, error } = await db
      .from("companies")
      .select("id, name")
      .eq("workspace_id", workspaceId)
      .is("deleted_at", null)
      .ilike("name", ilikeExact(owner.name))
      .limit(1)
      .maybeSingle();
    if (error) return { ok: false, error: friendlyDbError(error) };
    if (existing) {
      result = { kind: "company", id: existing.id, name: existing.name, created: false };
    } else {
      const { data, error: insertError } = await db
        .from("companies")
        .insert({ workspace_id: workspaceId, name: owner.name, ...mailing, notes: note })
        .select("id")
        .single();
      if (insertError) return { ok: false, error: friendlyDbError(insertError) };
      result = { kind: "company", id: data.id, name: owner.name, created: true };
    }
  }

  const field = result.kind === "contact" ? "owner_contact_id" : "owner_company_id";
  const sources: FieldSources = { ...parseFieldSources(property.field_sources) };
  sources[field] = {
    source: "data_api",
    label: `${RENTCAST_SOURCE} property record`,
    url: null,
    fetched_at: pull.fetched_at,
    user_id: ctx.user.id,
  };
  const { data: updated, error: updateError } = await db
    .from("properties")
    .update(
      result.kind === "contact"
        ? { owner_contact_id: result.id, field_sources: toJson(sources) }
        : { owner_company_id: result.id, field_sources: toJson(sources) },
    )
    .eq("workspace_id", workspaceId)
    .eq("id", propertyId)
    .is("owner_contact_id", null)
    .is("owner_company_id", null)
    .select("id");
  if (updateError) return { ok: false, error: friendlyDbError(updateError) };
  if (!updated?.length) return { ok: false, error: "You can't edit this property." };

  await writeAudit(db, {
    workspaceId,
    actorId: ctx.user.id,
    action: "property.owner_linked",
    entityType: "property",
    entityId: propertyId,
    diff: { [field]: result.id, created: result.created, from_pull: pull.id },
  });
  return { ok: true, data: result };
}

const BATCH = 25;

export type LinkManyResult = { linked: number; created: number; skipped: number; left: number };

/**
 * Writers: link owners for up to 25 properties that have a saved RentCast record and no owner
 * yet (ADR-076). One at a time, so two properties with the same owner share one contact.
 */
export async function linkMissingRecordOwners(input: {
  workspaceId: string;
}): Promise<ActionResult<LinkManyResult>> {
  const ws = z.uuid().safeParse(input.workspaceId);
  if (!ws.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const workspaceId = ws.data;
  const ids = await propertiesWithRecordAndNoOwner(ctx.supabase, workspaceId);
  if (ids === null) return { ok: false, error: "Couldn't read the property records." };
  const out: LinkManyResult = { linked: 0, created: 0, skipped: 0, left: 0 };
  let lastError: string | null = null;
  for (const id of ids.slice(0, BATCH)) {
    const r = await linkOne(ctx, workspaceId, id);
    if (r.ok) {
      out.linked += 1;
      if (r.data.created) out.created += 1;
    } else {
      out.skipped += 1;
      lastError = r.error;
    }
  }
  if (out.linked === 0 && out.skipped > 0 && lastError === "You can't edit this property.")
    return { ok: false, error: lastError };
  const rest = await propertiesWithRecordAndNoOwner(ctx.supabase, workspaceId);
  out.left = Math.max(0, (rest?.length ?? 0) - out.skipped);
  revalidateWorkspace();
  return { ok: true, data: out };
}
