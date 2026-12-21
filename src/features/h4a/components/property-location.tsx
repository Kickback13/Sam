"use client";

import { Loader2, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { SourceChip } from "@/components/common/source-chip";
import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { FieldSource } from "@/lib/field-sources";

import { mapsLink, SAN_DIEGO_COUNTY_GEOID } from "../geocode/census";
import { locateProperty } from "../server/geocode-actions";

/**
 * Map location (ADR-069): coordinates with their source, a Google Maps link, and a
 * button that asks the free US Census geocoder. Coordinates power "within N miles"
 * comps; they never replace a value someone entered or another source gave.
 */
export function PropertyLocation({
  propertyId,
  lat,
  lng,
  source,
  missNote,
  canWrite,
}: {
  propertyId: string;
  lat: number | null;
  lng: number | null;
  source: FieldSource | null;
  missNote: FieldSource | null;
  canWrite: boolean;
}) {
  const ws = useWorkspace();
  const router = useRouter();
  const [pending, start] = useTransition();
  const located = lat !== null && lng !== null;
  const fromCensus = source?.source === "census";

  const locate = () =>
    start(async () => {
      const r = await locateProperty({ workspaceId: ws.id, propertyId });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      if (r.data.status === "not_found") {
        toast.error("The Census couldn't match this address. Check the street, city and ZIP.");
      } else if (r.data.status === "kept") {
        toast.success("Coordinates already came from another source; nothing changed.");
      } else if (r.data.countyGeoid && r.data.countyGeoid !== SAN_DIEGO_COUNTY_GEOID) {
        toast.warning(`Located, but it's in ${r.data.county ?? "another"} County, not San Diego.`);
      } else {
        toast.success("Located");
      }
      router.refresh();
    });

  return (
    <Card data-testid="property-location">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="size-4" aria-hidden /> Map location
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 pt-2 text-sm">
        {located ? (
          <>
            <p className="tabular" data-testid="property-coordinates">
              {lat.toFixed(6)}, {lng.toFixed(6)}
            </p>
            <SourceChip source={source} />
            <p>
              <a
                href={mapsLink(lat, lng)}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-brand-accent-text hover:underline"
              >
                Open in Google Maps
              </a>
            </p>
          </>
        ) : (
          <p className="text-muted-foreground">
            No coordinates yet. They let Suggested comps measure distance in miles.
          </p>
        )}
        {missNote && !located ? (
          <p className="text-xs text-muted-foreground" data-testid="property-geocode-miss">
            {missNote.label}
          </p>
        ) : null}
        {canWrite && (!located || fromCensus) ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={locate}
            disabled={pending}
            data-testid="property-locate"
          >
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <MapPin aria-hidden />}
            {located ? "Look up again" : "Find on map (free)"}
          </Button>
        ) : null}
        {canWrite && !located ? (
          <p className="text-xs text-muted-foreground">
            Uses the US Census geocoder: free, no account. Only the street address is sent.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
