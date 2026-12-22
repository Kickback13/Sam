import { MapPinned } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, formatNumber } from "@/lib/format";

import { ACS_SOURCE_LABEL, AcsError, acsConfig, fetchAreaStats } from "../../area/acs";

const pct = (x: number | null) => (x === null ? null : `${Math.round(x * 1000) / 10}%`);

/**
 * Census neighborhood figures for the property's ZIP (ADR-074): a free reference for the
 * area. Never fills an input. Works without a key; CENSUS_API_KEY only raises the limit.
 */
export async function AreaStatsCard({ zip }: { zip: string | null }) {
  const { key, base, year } = acsConfig();
  const z = zip?.trim().slice(0, 5) ?? "";

  let stats: Awaited<ReturnType<typeof fetchAreaStats>> = null;
  let loadError: string | null = null;
  if (/^\d{5}$/.test(z)) {
    try {
      stats = await fetchAreaStats(z, { base, year, key });
    } catch (err) {
      loadError = err instanceof AcsError ? err.message : "Census figures couldn't be loaded.";
    }
  }

  let body: React.ReactNode;
  if (!/^\d{5}$/.test(z)) {
    body = (
      <p className="text-muted-foreground">Add the property&apos;s ZIP code to see area figures.</p>
    );
  } else if (loadError) {
    body = (
      <p className="text-muted-foreground" role="status">
        {loadError}
      </p>
    );
  } else if (!stats) {
    body = <p className="text-muted-foreground">The Census has no figures for ZIP {z}.</p>;
  } else {
    const rows: [string, string | null][] = [
      [
        "Median gross rent",
        stats.medianRent === null ? null : `${formatCurrency(stats.medianRent)}/mo`,
      ],
      [
        "Median household income",
        stats.medianIncome === null ? null : formatCurrency(stats.medianIncome),
      ],
      ["Renter-occupied homes", pct(stats.renterShare)],
      ["Vacant homes", pct(stats.vacancyRate)],
      ["Median home value", stats.medianValue === null ? null : formatCurrency(stats.medianValue)],
      ["Population", stats.population === null ? null : formatNumber(stats.population)],
    ];
    body = (
      <>
        <dl data-testid="area-stats">
          {rows.map(([label, value]) => (
            <div
              key={label}
              className="flex flex-wrap justify-between gap-x-3 border-b py-1 last:border-0"
            >
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-semibold tabular">{value ?? "—"}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground" data-testid="area-source">
          {ACS_SOURCE_LABEL} {stats.year - 4}–{stats.year} · ZIP {stats.zip} · area-wide figures for
          all homes, not this property. A reference, not an estimate.
        </p>
      </>
    );
  }

  return (
    <Card data-testid="area-stats-card">
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <MapPinned className="size-4" aria-hidden /> Neighborhood (Census)
        </CardTitle>
        <Badge variant="success">Free</Badge>
      </CardHeader>
      <CardContent className="space-y-2 pt-2 text-sm">{body}</CardContent>
    </Card>
  );
}
