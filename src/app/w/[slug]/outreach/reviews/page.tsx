import { Star } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";

import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { Badge } from "@/components/ui/badge";
import { OutreachTabs } from "@/features/outreach/components/outreach-chrome";
import { reviewQueue, REVIEW_WINDOW_DAYS } from "@/features/outreach/review-queue";
import { getOutreachSettings } from "@/features/outreach/server/queries";
import { loadReviewQueueInputs } from "@/features/outreach/server/review-queries";
import { formatDate, formatNumber } from "@/lib/format";
import { getWorkspaceContext } from "@/server/workspace";

export const metadata: Metadata = { title: "Reviews to ask" };

const MAX_ASKED_SHOWN = 50;

export default async function ReviewsPage({ params }: PageProps<"/w/[slug]/outreach/reviews">) {
  const { slug } = await params;
  const { workspace, canWrite } = await getWorkspaceContext(slug);
  const [{ deals, askedAt }, settings] = await Promise.all([
    loadReviewQueueInputs(workspace.id),
    getOutreachSettings(workspace.id),
  ]);
  const q = reviewQueue(deals, askedAt, new Date());
  const construction = workspace.businessType === "construction";
  const wonWord = construction ? "won or finished jobs" : "closed deals";

  return (
    <>
      <PageHeader
        title="Outreach"
        description={`Reviews: people from ${wonWord} in the last ${REVIEW_WINDOW_DAYS} days who haven't been asked for a Google review yet. Open one, send the request from your own email or phone, then log it — they move to "Already asked". Nothing is sent by the app.`}
      />
      <OutreachTabs slug={slug} active="reviews" />

      {!settings.googleReviewUrl ? (
        <p
          className="mb-4 rounded-xl border bg-card p-3 text-sm text-muted-foreground"
          data-testid="reviews-no-link"
        >
          No Google review link yet. Add it in{" "}
          <Link
            href={`/w/${slug}/settings/outreach`}
            className="font-semibold text-foreground underline"
          >
            Settings → Outreach
          </Link>{" "}
          so each contact&apos;s review card can fill it in.
        </p>
      ) : null}

      <section aria-labelledby="to-ask" className="mb-6">
        <h2 id="to-ask" className="mb-2 text-sm font-semibold">
          To ask ({formatNumber(q.toAsk.length)})
        </h2>
        {q.toAsk.length === 0 ? (
          <EmptyState
            icon={Star}
            title="No one to ask right now"
            description={
              construction
                ? "When a job moves to Won, In Progress, Complete or Review and has a main contact, that person shows up here."
                : "When a deal moves to Closed and has a main contact, that person shows up here."
            }
          />
        ) : (
          <ul className="space-y-2" data-testid="reviews-to-ask">
            {q.toAsk.map((r) => (
              <li
                key={r.dealId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3"
                data-testid="review-queue-row"
              >
                <div className="min-w-0">
                  <p className="font-semibold break-words">{r.contact.name}</p>
                  <p className="text-xs break-words text-muted-foreground">
                    {r.title} · {r.stageName} since {formatDate(r.wonAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {r.unreachable ? <Badge variant="secondary">No email or phone</Badge> : null}
                  <Link
                    href={`/w/${slug}/people/${r.contact.id}#review`}
                    className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-semibold hover:bg-muted"
                  >
                    {canWrite ? "Ask" : "Open"}
                    <span className="sr-only"> {r.contact.name}</span>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
        {q.skippedDnc > 0 ? (
          <p className="mt-2 text-xs text-muted-foreground" data-testid="reviews-skipped-dnc">
            {formatNumber(q.skippedDnc)} left out: marked do-not-contact.
          </p>
        ) : null}
      </section>

      <section aria-labelledby="asked">
        <h2 id="asked" className="mb-2 text-sm font-semibold">
          Already asked ({formatNumber(q.asked.length)})
        </h2>
        {q.asked.length === 0 ? (
          <p className="text-sm text-muted-foreground">No review requests logged yet.</p>
        ) : (
          <ul className="space-y-2" data-testid="reviews-asked">
            {q.asked.slice(0, MAX_ASKED_SHOWN).map((r) => (
              <li
                key={r.dealId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3"
              >
                <div className="min-w-0">
                  <Link
                    href={`/w/${slug}/people/${r.contact.id}`}
                    className="font-semibold break-words hover:underline"
                  >
                    {r.contact.name}
                  </Link>
                  <p className="text-xs break-words text-muted-foreground">{r.title}</p>
                </div>
                <span className="text-xs text-muted-foreground">Asked {formatDate(r.askedAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
