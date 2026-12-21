import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDate, formatDateTime } from "@/lib/format";

import { checkVerdict, compareListingWithRecord } from "../county/record-check";
import { propertyFacts, RENTCAST_SOURCE } from "../property-data/rentcast";
import type { ListingRecordCheck } from "../server/listing-record-queries";
import { ListingRecordButton } from "./listing-record-button";

const VERDICT = {
  match: { label: "Matches the listing", variant: "success" },
  mismatch: { label: "Differs from the listing", variant: "danger" },
  inconclusive: { label: "Nothing to compare", variant: "secondary" },
} as const;

/**
 * Deal Finder: compare a listing with its property record from RentCast (ADR-072). Free on
 * RentCast's developer plan; every request counts against the workspace's monthly limit.
 */
export function ListingRecordPanel({
  listingId,
  listing,
  connected,
  used,
  limit,
  check,
  settingsHref,
}: {
  listingId: string;
  listing: { apn: string | null; units: number | null; year_built: number | null };
  connected: boolean;
  used: number;
  limit: number;
  check: ListingRecordCheck | null;
  settingsHref: string;
}) {
  if (!connected)
    return (
      <div
        className="rounded-md border border-dashed px-3 py-2 text-xs"
        data-testid="county-status"
      >
        <p className="font-semibold">Record check: Not connected</p>
        <p className="text-muted-foreground">
          Connect RentCast (it has a free plan) in{" "}
          <Link href={settingsHref} className="font-semibold text-brand-accent-text underline">
            Settings → Integrations
          </Link>{" "}
          to compare this listing with the county assessor&apos;s data. Verify by hand for now.
        </p>
      </div>
    );

  const facts = check?.status === "found" ? propertyFacts(check.record) : null;
  const rows = facts ? compareListingWithRecord(listing, facts) : [];
  const verdict = facts ? checkVerdict(rows) : null;
  return (
    <div className="space-y-2 rounded-md border px-3 py-2 text-xs" data-testid="county-status">
      <p className="font-semibold">
        Record check{" "}
        <span className="font-normal text-muted-foreground">
          · {used} of {limit} requests used this month
        </span>
      </p>
      {check?.status === "not_found" && (
        <p className="text-muted-foreground" data-testid="listing-record-miss">
          {check.message ?? "No record for this address."} Checked {formatDateTime(check.fetchedAt)}
          .
        </p>
      )}
      {facts && verdict && (
        <div data-testid="listing-record-result" className="space-y-1.5">
          <Badge variant={VERDICT[verdict].variant}>{VERDICT[verdict].label}</Badge>
          <table className="w-full text-left">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-0.5 font-normal"></th>
                <th className="py-0.5 font-normal">Listing</th>
                <th className="py-0.5 font-normal">Record</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.field} data-result={r.result}>
                  <th className="py-0.5 pr-2 font-semibold">{r.label}</th>
                  <td className="py-0.5 pr-2">{r.listing ?? "—"}</td>
                  <td className={r.result === "different" ? "py-0.5 font-semibold" : "py-0.5"}>
                    {r.record ?? "—"}
                    {r.result === "different" && " (differs)"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {facts.ownerNames.length > 0 && (
            <p>
              <span className="text-muted-foreground">Owner of record:</span>{" "}
              {facts.ownerNames.join(", ")}
            </p>
          )}
          {(facts.lastSaleDate || facts.lastSalePrice) && (
            <p>
              <span className="text-muted-foreground">Last sale:</span>{" "}
              {[formatDate(facts.lastSaleDate), formatCurrency(facts.lastSalePrice)]
                .filter((v) => v && v !== "—")
                .join(" · ")}
            </p>
          )}
          <p className="text-muted-foreground">
            Source: {RENTCAST_SOURCE} property record (from county assessor data) ·{" "}
            {formatDateTime(check!.fetchedAt)}. Nothing on the listing changes; use Mark verified or
            Mark mismatch above.
          </p>
        </div>
      )}
      <ListingRecordButton listingId={listingId} again={check !== null} />
    </div>
  );
}
