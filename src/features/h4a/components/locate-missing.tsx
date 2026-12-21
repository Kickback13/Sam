"use client";

import { Loader2, MapPin } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

import { locateMissingProperties } from "../server/geocode-actions";

/** "N properties have no map location" with a button that locates 25 at a time (ADR-069). */
export function LocateMissing({ count }: { count: number }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const r = await locateMissingProperties({ workspaceId: ws.id });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      const { located, notFound, failed, left } = r.data;
      toast.success(
        [
          `Located ${formatNumber(located)}`,
          notFound ? `${formatNumber(notFound)} not matched` : null,
          failed ? `${formatNumber(failed)} failed` : null,
          left ? `${formatNumber(left)} left — run it again` : null,
        ]
          .filter(Boolean)
          .join(" · "),
      );
      router.refresh();
    });
  return (
    <div
      className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-sm"
      data-testid="locate-missing"
    >
      <p className="text-muted-foreground">
        {formatNumber(count)} {count === 1 ? "property has" : "properties have"} no map location
        yet. Coordinates let Suggested comps measure distance in miles.
      </p>
      <Button type="button" size="sm" variant="outline" onClick={run} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <MapPin aria-hidden />}
        Find on map (free, 25 at a time)
      </Button>
    </div>
  );
}
