/**
 * "Reviews to ask" (ADR-067). Pure: turns won deals (AZH: Won → Review stages;
 * Housing4All: Closed) and the review requests already logged into two lists:
 * people to ask, and people already asked. One row per person (their latest won
 * deal). The app sends nothing; each row opens the contact's review card.
 */

export type WonDeal = {
  dealId: string;
  title: string;
  stageName: string;
  /** When the deal reached its current stage (or closed). */
  wonAt: string;
  contact: {
    id: string;
    name: string;
    dnc: boolean;
    hasEmail: boolean;
    hasPhone: boolean;
  };
};

export type ReviewQueueRow = WonDeal & {
  /** No email and no phone on file: nothing to open. */
  unreachable: boolean;
};

export type AskedRow = WonDeal & { askedAt: string };

export type ReviewQueue = {
  toAsk: ReviewQueueRow[];
  asked: AskedRow[];
  /** People skipped because they are marked do-not-contact. */
  skippedDnc: number;
};

/** Won deals older than this are left out of "to ask": too late to ask. */
export const REVIEW_WINDOW_DAYS = 365;

const time = (iso: string) => new Date(iso).getTime();

/**
 * @param deals won deals with a primary contact (any order)
 * @param askedAt latest logged review request per contact id
 */
export function reviewQueue(
  deals: WonDeal[],
  askedAt: ReadonlyMap<string, string>,
  now: Date,
  windowDays = REVIEW_WINDOW_DAYS,
): ReviewQueue {
  const latest = new Map<string, WonDeal>();
  for (const d of deals) {
    const prev = latest.get(d.contact.id);
    if (!prev || time(d.wonAt) > time(prev.wonAt)) latest.set(d.contact.id, d);
  }
  const cutoff = now.getTime() - windowDays * 86_400_000;
  const toAsk: ReviewQueueRow[] = [];
  const asked: AskedRow[] = [];
  let skippedDnc = 0;
  for (const d of latest.values()) {
    const at = askedAt.get(d.contact.id);
    if (at) {
      asked.push({ ...d, askedAt: at });
      continue;
    }
    if (d.contact.dnc) {
      skippedDnc += 1;
      continue;
    }
    if (time(d.wonAt) < cutoff) continue;
    toAsk.push({ ...d, unreachable: !d.contact.hasEmail && !d.contact.hasPhone });
  }
  toAsk.sort((a, b) => time(b.wonAt) - time(a.wonAt));
  asked.sort((a, b) => time(b.askedAt) - time(a.askedAt));
  return { toAsk, asked, skippedDnc };
}
