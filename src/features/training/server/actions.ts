"use server";

import { z } from "zod";

import { zodFieldErrors, type ActionResult } from "@/lib/validation/common";
import { actionContext, NOT_SIGNED_IN, revalidateWorkspace } from "@/server/action-context";
import { writeAudit } from "@/server/audit";
import { friendlyDbError } from "@/server/errors";

import { parseDuration, parseYouTubeId } from "../training";

const ADMIN_ONLY = "Only an owner or admin can change training videos.";
const denied = (e: { code?: string } | null) =>
  e?.code === "42501" ? ADMIN_ONLY : friendlyDbError(e);

const videoSchema = z.object({
  section: z.string().trim().min(1, "Pick a section").max(60),
  title: z.string().trim().min(1, "Add a title").max(120),
  youtube_url: z
    .string()
    .trim()
    .min(1, "Paste the YouTube link")
    .transform((v, ctx) => {
      const id = parseYouTubeId(v);
      if (!id) {
        ctx.addIssue({
          code: "custom",
          message: "That isn't a YouTube video link. Copy it from YouTube's Share button.",
        });
        return z.NEVER;
      }
      return id;
    }),
  duration: z
    .string()
    .trim()
    .max(10)
    .default("")
    .transform((v, ctx) => {
      const s = parseDuration(v);
      if (s !== null && (!Number.isFinite(s) || s < 1 || s > 36000)) {
        ctx.addIssue({ code: "custom", message: "Use minutes:seconds, e.g. 1:45" });
        return z.NEVER;
      }
      return s;
    }),
  audience: z.enum(["everyone", "admins"]),
  steps: z.string().trim().max(4000).default(""),
  position: z.coerce.number().int().min(0).max(10000).default(0),
});

export async function saveTrainingVideo(input: {
  workspaceId: string;
  id?: string | null;
  values: unknown;
}): Promise<ActionResult<{ id: string }>> {
  const env = z.object({ workspaceId: z.uuid(), id: z.uuid().nullish() }).safeParse(input);
  const parsed = videoSchema.safeParse(input.values);
  if (!env.success) return { ok: false, error: "Invalid request" };
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the highlighted fields",
      fieldErrors: zodFieldErrors(parsed.error),
    };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, id } = env.data;
  const { youtube_url, duration, ...rest } = parsed.data;
  const row = { ...rest, youtube_id: youtube_url, duration_seconds: duration };

  const result = id
    ? await ctx.supabase
        .from("training_videos")
        .update(row)
        .eq("id", id)
        .eq("workspace_id", workspaceId)
        .select("id")
        .maybeSingle()
    : await ctx.supabase
        .from("training_videos")
        .insert({ ...row, workspace_id: workspaceId })
        .select("id")
        .single();
  if (result.error) return { ok: false, error: denied(result.error) };
  // An update that RLS filtered out returns no row rather than an error.
  if (!result.data) return { ok: false, error: ADMIN_ONLY };

  await writeAudit(ctx.supabase, {
    workspaceId,
    actorId: ctx.user.id,
    action: id ? "training.video_updated" : "training.video_added",
    entityType: "training_video",
    entityId: result.data.id,
    diff: { section: row.section, title: row.title, youtube_id: row.youtube_id },
  });
  revalidateWorkspace();
  return { ok: true, data: { id: result.data.id } };
}

export async function deleteTrainingVideo(input: {
  workspaceId: string;
  id: string;
}): Promise<ActionResult> {
  const env = z.object({ workspaceId: z.uuid(), id: z.uuid() }).safeParse(input);
  if (!env.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { data, error } = await ctx.supabase
    .from("training_videos")
    .delete()
    .eq("id", env.data.id)
    .eq("workspace_id", env.data.workspaceId)
    .select("id, title");
  if (error) return { ok: false, error: denied(error) };
  if (!data?.length) return { ok: false, error: ADMIN_ONLY };
  await writeAudit(ctx.supabase, {
    workspaceId: env.data.workspaceId,
    actorId: ctx.user.id,
    action: "training.video_removed",
    entityType: "training_video",
    entityId: env.data.id,
    diff: { title: data[0].title },
  });
  revalidateWorkspace();
  return { ok: true, data: undefined };
}

export async function setTrainingWatched(input: {
  workspaceId: string;
  videoId: string;
  watched: boolean;
}): Promise<ActionResult> {
  const env = z
    .object({ workspaceId: z.uuid(), videoId: z.uuid(), watched: z.boolean() })
    .safeParse(input);
  if (!env.success) return { ok: false, error: "Invalid request" };
  const ctx = await actionContext();
  if (!ctx) return NOT_SIGNED_IN;
  const { workspaceId, videoId, watched } = env.data;
  const { error } = watched
    ? await ctx.supabase
        .from("training_views")
        .upsert(
          { workspace_id: workspaceId, video_id: videoId, user_id: ctx.user.id },
          { onConflict: "video_id,user_id", ignoreDuplicates: true },
        )
    : await ctx.supabase
        .from("training_views")
        .delete()
        .eq("video_id", videoId)
        .eq("user_id", ctx.user.id);
  if (error) return { ok: false, error: friendlyDbError(error) };
  // No audit_log entry: the training_views row is itself the record (who, which video,
  // when), and viewers, who can't write the audit log, mark videos watched too.
  revalidateWorkspace();
  return { ok: true, data: undefined };
}
