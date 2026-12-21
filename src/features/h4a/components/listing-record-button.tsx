"use client";

import { Loader2, SearchCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { useHydrated } from "@/lib/use-hydrated";

import { checkListingRecord } from "../server/listing-record";

/** One RentCast request for this listing's property record (ADR-072). */
export function ListingRecordButton({ listingId, again }: { listingId: string; again: boolean }) {
  const ws = useWorkspace();
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  if (!ws.canWrite) return null;
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={!hydrated || pending}
      data-testid="listing-record-check"
      onClick={() =>
        start(async () => {
          const r = await checkListingRecord({ workspaceId: ws.id, listingId });
          if (!r.ok) {
            toast.error(r.error);
            return;
          }
          toast.success(
            `${r.data.status === "found" ? "Record found" : "No record for this address"} · ${r.data.used} of ${r.data.limit} requests used this month`,
          );
          router.refresh();
        })
      }
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <SearchCheck aria-hidden />}
      {again ? "Check again (1 request)" : "Check the property record (1 request)"}
    </Button>
  );
}
