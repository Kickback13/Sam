import { Landmark } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";

import {
  BEDROOMS,
  fetchFmr,
  fmrFor,
  HUD_SOURCE_LABEL,
  hudConfig,
  hudEntityForCounty,
  HudError,
} from "../../rents/hud";

/**
 * HUD Fair Market Rents for the property's ZIP (ADR-070): a free reference for rent
 * assumptions. Shows "Not connected" until HUD_API_TOKEN is set; never fills an input.
 */
export async function HudRentCard({ zip, county }: { zip: string | null; county: string | null }) {
  const { token, base } = hudConfig();
  const entity = hudEntityForCounty(county);

  let area: Awaited<ReturnType<typeof fetchFmr>> = null;
  let loadError: string | null = null;
  if (token && entity) {
    try {
      area = await fetchFmr(entity, { token, base });
    } catch (err) {
      loadError = err instanceof HudError ? err.message : "HUD's rent data couldn't be loaded.";
    }
  }
  const hit = area ? fmrFor(area, zip) : null;

  let body: React.ReactNode;
  if (!token) {
    body = (
      <p className="text-muted-foreground" data-testid="hud-not-connected">
        Not connected. HUD&apos;s rent data is free: Sam creates a token at huduser.gov (API →
        Create token) and it&apos;s added to the hosting settings as HUD_API_TOKEN.
      </p>
    );
  } else if (!entity) {
    body = (
      <p className="text-muted-foreground">
        No HUD figure set up for {county ? `${county} County` : "this county"} yet.
      </p>
    );
  } else if (loadError) {
    body = (
      <p className="text-muted-foreground" role="status">
        {loadError}
      </p>
    );
  } else if (!area || !hit) {
    body = <p className="text-muted-foreground">HUD has no figure for ZIP {zip ?? "(none)"}.</p>;
  } else {
    body = (
      <>
        <dl className="grid grid-cols-5 gap-1 text-center" data-testid="hud-rents">
          {BEDROOMS.map((b, i) => (
            <div key={b} className="rounded-md bg-muted px-1 py-2">
              <dt className="text-[11px] text-muted-foreground">{b}</dt>
              <dd className="text-sm font-semibold tabular">
                {hit.row.rents[i] ? formatCurrency(hit.row.rents[i]) : "—"}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-muted-foreground" data-testid="hud-source">
          {HUD_SOURCE_LABEL}
          {area.year ? ` FY${area.year}` : ""} ·{" "}
          {hit.byZip ? `ZIP ${hit.row.zip}` : (area.areaName ?? "area-wide")} · monthly gross rent
          (rent + utilities) at the 40th percentile. A reference, not an estimate.
        </p>
      </>
    );
  }

  return (
    <Card data-testid="hud-rent-card">
      <CardHeader className="flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Landmark className="size-4" aria-hidden /> HUD fair market rent
        </CardTitle>
        <Badge variant={token ? "success" : "secondary"}>{token ? "Free" : "Not connected"}</Badge>
      </CardHeader>
      <CardContent className="space-y-2 pt-2 text-sm">{body}</CardContent>
    </Card>
  );
}
