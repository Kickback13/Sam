"use server";

import { z } from "zod";

import type { ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN } from "@/server/action-context";
import { writeAudit } from "@/server/audit";

import { MAX_LETTERS } from "../letters";
import { audienceSchema } from "../schema";

const schema = z.object({
  workspaceId: z.uuid(),
  kind: z.enum(["letters", "labels"]),
  count: z.number().int().min(1).max(MAX_LETTERS),
  audience: audienceSchema,
});

/** Record that someone printed letters or labels (who, how many, for which audience). */
export async function recordLetterPrint(input: z.input<typeof schema>): Promise<ActionResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, kind, count, audience } = parsed.data;
  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: kind === "letters" ? "letters.printed" : "letters.labels_printed",
    entityType: "letters",
    diff: { count, audience },
  });
  return { ok: true, data: undefined };
}
