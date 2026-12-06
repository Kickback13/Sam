"use client";

import { CheckCircle2, Circle, Clock, Loader2, Lock, Pencil, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { useWorkspace } from "@/components/shell/workspace-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { useHydrated } from "@/lib/use-hydrated";

import type { TrainingVideo, TrainingView } from "../server/queries";
import { deleteTrainingVideo, setTrainingWatched } from "../server/actions";
import { embedUrl, formatDuration } from "../training";
import { VideoForm } from "./video-form";

export function VideoCard({ video, views }: { video: TrainingVideo; views: TrainingView[] }) {
  const ws = useWorkspace();
  const router = useRouter();
  const hydrated = useHydrated();
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const mine = views.some((v) => v.userId === ws.userId);
  const length = formatDuration(video.durationSeconds);
  const steps = video.steps
    .split("\n")
    .map((s) => s.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, "").trim())
    .filter(Boolean);

  if (editing)
    return (
      <VideoForm
        initial={{
          id: video.id,
          section: video.section,
          title: video.title,
          youtube_url: `https://youtu.be/${video.youtubeId}`,
          duration: length ?? "",
          audience: video.audience,
          steps: video.steps,
          position: video.position,
        }}
        onDone={() => setEditing(false)}
        onCancel={() => setEditing(false)}
      />
    );

  return (
    <article
      className="overflow-hidden rounded-xl border bg-card"
      data-testid="training-video"
      aria-labelledby={`tv-${video.id}`}
    >
      <div className="aspect-video bg-black">
        <iframe
          src={embedUrl(video.youtubeId)}
          title={`Training video: ${video.title}`}
          className="size-full"
          loading="lazy"
          allow="encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 id={`tv-${video.id}`} className="text-base font-bold">
            {video.title}
          </h3>
          <div className="flex flex-wrap gap-1.5">
            {length && (
              <Badge variant="secondary">
                <Clock className="size-3" aria-hidden /> {length}
              </Badge>
            )}
            {video.audience === "admins" ? (
              <Badge variant="warning">
                <Lock className="size-3" aria-hidden /> Owners and admins
              </Badge>
            ) : (
              <Badge variant="outline">Everyone</Badge>
            )}
          </div>
        </div>

        {steps.length > 0 && (
          <details className="group text-sm">
            <summary className="cursor-pointer font-semibold text-brand-accent-text">
              Written steps
            </summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
              {steps.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </details>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={mine ? "secondary" : "default"}
            aria-pressed={mine}
            disabled={!hydrated || pending}
            data-testid="training-watched"
            onClick={() =>
              start(async () => {
                const r = await setTrainingWatched({
                  workspaceId: ws.id,
                  videoId: video.id,
                  watched: !mine,
                });
                if (!r.ok) toast.error(r.error);
                else router.refresh();
              })
            }
          >
            {pending ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : mine ? (
              <CheckCircle2 aria-hidden />
            ) : (
              <Circle aria-hidden />
            )}
            {mine ? "Watched" : "Mark as watched"}
          </Button>
          {ws.isAdmin && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setEditing(true)}
                aria-label={`Edit ${video.title}`}
              >
                <Pencil aria-hidden /> Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={!hydrated || pending}
                aria-label={`Remove ${video.title}`}
                onClick={() => {
                  if (!confirm(`Remove “${video.title}” from Training? The YouTube video stays.`))
                    return;
                  start(async () => {
                    const r = await deleteTrainingVideo({ workspaceId: ws.id, id: video.id });
                    if (!r.ok) toast.error(r.error);
                    else {
                      toast.success("Video removed");
                      router.refresh();
                    }
                  });
                }}
              >
                <Trash2 aria-hidden /> Remove
              </Button>
            </>
          )}
        </div>

        {ws.isAdmin && <WhoWatched views={views} />}
      </div>
    </article>
  );
}

function WhoWatched({ views }: { views: TrainingView[] }) {
  const ws = useWorkspace();
  const byId = new Map(views.map((v) => [v.userId, v]));
  const watched = ws.members.filter((m) => byId.has(m.id));
  const notYet = ws.members.filter((m) => !byId.has(m.id));
  return (
    <div className="border-t pt-3 text-xs" data-testid="training-who-watched">
      <p className="font-semibold">
        Watched by {watched.length} of {ws.members.length}
      </p>
      {watched.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-muted-foreground">
          {watched.map((m) => (
            <li key={m.id}>
              {m.name} · {formatDate(byId.get(m.id)!.watchedAt)}
            </li>
          ))}
        </ul>
      )}
      {notYet.length > 0 && (
        <p className="mt-1 text-muted-foreground">
          Not yet: {notYet.map((m) => m.name).join(", ")}
        </p>
      )}
    </div>
  );
}
