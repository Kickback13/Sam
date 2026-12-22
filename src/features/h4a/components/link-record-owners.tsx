"use client";

import { Loader2, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { useWorkspace } from "@/components/shell/workspace-provider";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

import { linkMissingRecordOwners } from "../server/record-owner";

/** "N properties have an owner on their record" with a button that links 25 at a time (ADR-076). */
export function LinkRecordOwners({ count }: { count: number }) {
  const ws = useWorkspace();
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const r = await linkMissingRecordOwners({ workspaceId: ws.id });
      if (!r.ok) {
        toast.error(r.error);
        return;
      }
      const { linked, created, skipped, left } = r.data;
      toast.success(
        [
          `Linked ${formatNumber(linked)} owner${linked === 1 ? "" : "s"}`,
          created ? `${formatNumber(created)} new` : null,
          skipped ? `${formatNumber(skipped)} skipped` : null,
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
      data-testid="link-record-owners"
    >
      <p className="text-muted-foreground">
        {formatNumber(count)} {count === 1 ? "property has" : "properties have"} an owner on its
        RentCast record but no owner linked. Linking uses the saved record: no new request.
      </p>
      <Button type="button" size="sm" variant="outline" onClick={run} disabled={pending}>
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <UserPlus aria-hidden />}
        Add owners to People (25 at a time)
      </Button>
    </div>
  );
}
