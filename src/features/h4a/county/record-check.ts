/**
 * Listing vs. property record (ADR-072). Pure: compares what a listing says with what the
 * property record (RentCast, built from county assessor data) says, field by field.
 */
import type { PropertyFacts } from "../property-data/rentcast";

export type CheckRow = {
  field: "apn" | "units" | "year_built";
  label: string;
  listing: string | null;
  record: string | null;
  /** same / different, or unknown when either side is blank. */
  result: "same" | "different" | "unknown";
};

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");

function row(
  field: CheckRow["field"],
  label: string,
  listing: string | null,
  record: string | null,
  same: (a: string, b: string) => boolean,
): CheckRow {
  const result = !listing || !record ? "unknown" : same(listing, record) ? "same" : "different";
  return { field, label, listing, record, result };
}

export function compareListingWithRecord(
  listing: { apn: string | null; units: number | null; year_built: number | null },
  facts: Pick<PropertyFacts, "apn" | "units" | "yearBuilt">,
): CheckRow[] {
  const n = (v: number | null) => (v == null ? null : String(v));
  return [
    row("apn", "APN", listing.apn?.trim() || null, facts.apn, (a, b) => digits(a) === digits(b)),
    row("units", "Units", n(listing.units), n(facts.units), (a, b) => a === b),
    row("year_built", "Year built", n(listing.year_built), n(facts.yearBuilt), (a, b) => a === b),
  ];
}

/** "match" only when at least one field agrees and none disagree. */
export function checkVerdict(rows: CheckRow[]): "match" | "mismatch" | "inconclusive" {
  if (rows.some((r) => r.result === "different")) return "mismatch";
  return rows.some((r) => r.result === "same") ? "match" : "inconclusive";
}
