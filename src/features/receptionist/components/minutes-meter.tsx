import { Gauge } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

import type { AiMinutesUsage } from "../server/queries";
import { toMinutes, usageLevel, type PlanConfig } from "../usage";

const LEVEL = {
  ok: { badge: "success", label: "Plenty left", bar: "bg-brand-primary" },
  warn: { badge: "warning", label: "Running low", bar: "bg-amber-500" },
  over: { badge: "danger", label: "Used up", bar: "bg-red-600" },
} as const;

function longDate(ymd: string) {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** "About 11 of 15 AI minutes used" for the voice account both businesses share. */
export function MinutesMeter({
  usage,
  plan,
  resetsOn,
}: {
  usage: AiMinutesUsage;
  plan: PlanConfig;
  /** "YYYY-MM-DD" */
  resetsOn: string;
}) {
  const used = toMinutes(usage.totalSecs);
  const level = usageLevel(usage.totalSecs, plan.monthlyMinutes);
  const l = LEVEL[level];
  const pct = Math.min(100, (usage.totalSecs / (plan.monthlyMinutes * 60)) * 100);
  const shared = usage.otherBusinesses.length > 0;
  return (
    <section
      className="mb-4 rounded-xl border bg-card p-3 text-sm"
      aria-labelledby="ai-minutes-heading"
      data-testid="ai-minutes"
      data-level={level}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ai-minutes-heading" className="flex items-center gap-1.5 font-semibold">
          <Gauge className="size-4 text-muted-foreground" aria-hidden /> AI minutes this month
        </h2>
        <Badge variant={l.badge}>{l.label}</Badge>
      </div>
      <p className="mt-1" data-testid="ai-minutes-used">
        About <strong>{formatNumber(used)}</strong> of {formatNumber(plan.monthlyMinutes)} minutes
        used
        {shared && (
          <>
            {" "}
            (this business: {formatNumber(toMinutes(usage.hereSecs))}, plus{" "}
            {usage.otherBusinesses.join(", ")})
          </>
        )}
        . Resets {longDate(resetsOn)}.
      </p>
      <div
        className="mt-2 h-2 rounded-full bg-muted"
        role="progressbar"
        aria-label="AI minutes used"
        aria-valuemin={0}
        aria-valuemax={plan.monthlyMinutes}
        aria-valuenow={Math.min(used, plan.monthlyMinutes)}
        aria-valuetext={`${used} of ${plan.monthlyMinutes} minutes`}
      >
        <div className={cn("h-full rounded-full", l.bar)} style={{ width: `${pct}%` }} />
      </div>
      {level !== "ok" && (
        <p className="mt-2 text-xs" data-testid="ai-minutes-warning">
          {level === "over"
            ? "The voice plan's minutes are used up, so the AI may not answer until they reset. "
            : "The voice plan is close to its limit. "}
          A larger ElevenLabs plan costs money and needs Keanu&apos;s OK; then set
          ELEVENLABS_MONTHLY_MINUTES to its minutes.
        </p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        Counts calls the AI answered, for every business you can see that shares the voice account.
        Close to, not exactly, what ElevenLabs bills.
      </p>
    </section>
  );
}
