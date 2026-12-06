import "server-only";

import { createClient } from "@/lib/supabase/server";

export type TrainingVideo = {
  id: string;
  section: string;
  title: string;
  youtubeId: string;
  durationSeconds: number | null;
  audience: "everyone" | "admins";
  steps: string;
  position: number;
  updatedAt: string;
};

export type TrainingView = { videoId: string; userId: string; watchedAt: string };

/** Videos this person may see (RLS hides admins-only videos from agents and viewers). */
export async function listTrainingVideos(workspaceId: string): Promise<TrainingVideo[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("training_videos")
    .select(
      "id, section, title, youtube_id, duration_seconds, audience, steps, position, updated_at",
    )
    .eq("workspace_id", workspaceId)
    .order("position")
    .order("title")
    .limit(500);
  if (error) throw error;
  return (data ?? []).map((v) => ({
    id: v.id,
    section: v.section,
    title: v.title,
    youtubeId: v.youtube_id,
    durationSeconds: v.duration_seconds,
    audience: v.audience === "admins" ? "admins" : "everyone",
    steps: v.steps,
    position: v.position,
    updatedAt: v.updated_at,
  }));
}

/** Own "watched" marks, plus everyone's for owners/admins (RLS decides). */
export async function listTrainingViews(workspaceId: string): Promise<TrainingView[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("training_views")
    .select("video_id, user_id, watched_at")
    .eq("workspace_id", workspaceId)
    .limit(5000);
  if (error) throw error;
  return (data ?? []).map((v) => ({
    videoId: v.video_id,
    userId: v.user_id,
    watchedAt: v.watched_at,
  }));
}
