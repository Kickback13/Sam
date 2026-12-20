import "server-only";

import { inngest } from "@/features/h4a/jobs/client";

import { digestKeys, previousDay } from "../digest";
import { digestDeps, runDigest } from "../server/digest-job";

/**
 * Receptionist morning summary (ADR-056): 7:30 AM Pacific, every day. One step
 * per business key in RECEPTIONIST_DIGEST_KEYS; a business with the summary
 * switched off is skipped by the database. No keys ⇒ nothing happens.
 */
export const receptionistMorningDigest = inngest.createFunction(
  {
    id: "receptionist-morning-digest",
    name: "Receptionist: morning summary of yesterday's calls",
    retries: 2,
    triggers: [{ cron: "TZ=America/Los_Angeles 30 7 * * *" }],
  },
  async ({ step }) => {
    const keys = digestKeys();
    const day = previousDay(new Date(), "America/Los_Angeles");
    const results = [];
    for (const [i, key] of keys.entries()) {
      results.push(await step.run(`business-${i + 1}`, () => runDigest(key, day, digestDeps())));
    }
    return { day, results };
  },
);

export const receptionistFunctions = [receptionistMorningDigest];
