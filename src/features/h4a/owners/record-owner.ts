/**
 * Owner of record → People or Companies (ADR-073). Pure: turns the owner on a RentCast
 * property record into what the app creates: a person (first/last name) or an entity
 * (trust, LLC, partnership…) with its mailing address.
 */
import type { RentCastProperty } from "../property-data/rentcast";

const ENTITY =
  /\b(L\.?L\.?C|L\.?L\.?P|L\.?P|INC|INCORPORATED|CORP|CORPORATION|CO|COMPANY|LTD|LIMITED|TRUST|TR|TRUSTEE|TRUSTEES|ESTATE|PARTNERS|PARTNERSHIP|HOLDINGS|PROPERTIES|INVESTMENTS|ASSOCIATES|FUND|BANK|CHURCH|CITY|COUNTY|DISTRICT|FOUNDATION)\b\.?/i;

/** Abbreviations that stay in capitals after tidying an all-caps name. */
const KEEP_UPPER = /\b(Llc|Llp|Lp|Ii|Iii|Iv|Usa|Po|Dba|Tic)\b/g;

export type RecordOwner =
  | { kind: "person"; name: string; firstName: string; lastName: string | null }
  | { kind: "entity"; name: string };

export type OwnerMailing = {
  address: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};

/** "JOHN SMITH" → "John Smith"; mixed case is left alone. */
export function tidyName(raw: string): string {
  const s = raw.replace(/\s+/g, " ").trim();
  if (s !== s.toUpperCase()) return s;
  return s
    .toLowerCase()
    .replace(/(^|[\s'-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase())
    .replace(KEEP_UPPER, (w) => w.toUpperCase());
}

export function classifyOwner(raw: string, ownerType?: string | null): RecordOwner | null {
  const name = tidyName(raw);
  if (!name) return null;
  const entity =
    ownerType?.toLowerCase() === "organization" ||
    (ownerType?.toLowerCase() !== "individual" && ENTITY.test(name));
  if (entity) return { kind: "entity", name: name.slice(0, 200) };
  // "Smith, John" (assessor order) or "John Smith".
  const comma = name.indexOf(",");
  if (comma > 0) {
    const last = name.slice(0, comma).trim();
    const first = name.slice(comma + 1).trim();
    if (first)
      return {
        kind: "person",
        name: [first, last].filter(Boolean).join(" "),
        firstName: first.slice(0, 100),
        lastName: last.slice(0, 100) || null,
      };
  }
  const parts = name.split(" ");
  return {
    kind: "person",
    name,
    firstName: parts[0].slice(0, 100),
    lastName: parts.slice(1).join(" ").slice(0, 100) || null,
  };
}

/** The first owner on the record (others are named in the note), with the mailing address. */
export function recordOwner(
  r: RentCastProperty,
): { owner: RecordOwner; others: string[]; mailing: OwnerMailing } | null {
  const names = (r.owner?.names ?? []).filter(
    (n): n is string => typeof n === "string" && n.trim() !== "",
  );
  if (!names.length) return null;
  const owner = classifyOwner(names[0], r.owner?.type);
  if (!owner) return null;
  const m = r.owner?.mailingAddress;
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const line1 = [s(m?.addressLine1), s(m?.addressLine2)].filter(Boolean).join(" ") || null;
  const mailing: OwnerMailing = line1
    ? { address: line1, city: s(m?.city), state: s(m?.state), zip: s(m?.zipCode) }
    : splitAddress(s(m?.formattedAddress));
  return { owner, others: names.slice(1).map(tidyName), mailing };
}

/** "PO Box 100, La Jolla, CA 92037" → parts. Anything else stays whole in `address`. */
export function splitAddress(formatted: string | null): OwnerMailing {
  if (!formatted) return { address: null, city: null, state: null, zip: null };
  const m = formatted.match(/^(.+),\s*([^,]+),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$/);
  if (!m) return { address: formatted, city: null, state: null, zip: null };
  return { address: m[1].trim(), city: m[2].trim(), state: m[3].toUpperCase(), zip: m[4] };
}

/** Escape % and _ for an exact, case-insensitive ilike match. */
export function ilikeExact(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}
