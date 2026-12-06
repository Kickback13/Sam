import { GraduationCap } from "lucide-react";
import type { Metadata } from "next";

import { EmptyState } from "@/components/common/empty-state";
import { PageHeader } from "@/components/common/page-header";
import { AddVideo } from "@/features/training/components/add-video";
import { TeamProgress } from "@/features/training/components/team-progress";
import { VideoCard } from "@/features/training/components/video-card";
import { listTrainingVideos, listTrainingViews } from "@/features/training/server/queries";
import { groupBySection } from "@/features/training/training";
import { getWorkspaceContext } from "@/server/workspace";

export const metadata: Metadata = { title: "Training" };

export default async function TrainingPage({ params }: PageProps<"/w/[slug]/training">) {
  const { slug } = await params;
  const { workspace, user, isAdmin } = await getWorkspaceContext(slug);
  const [videos, views] = await Promise.all([
    listTrainingVideos(workspace.id),
    listTrainingViews(workspace.id),
  ]);
  const groups = groupBySection(videos, workspace.businessType);
  const mine = new Set(views.filter((v) => v.userId === user.id).map((v) => v.videoId));
  const watchedCount = videos.filter((v) => mine.has(v.id)).length;

  return (
    <>
      <PageHeader
        title="Training"
        description="Short how-to videos for this workspace, with the steps written underneath. Mark each one as watched when you're done."
      />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        {videos.length > 0 && (
          <p className="text-sm text-muted-foreground" data-testid="training-my-progress">
            You&apos;ve watched{" "}
            <span className="font-semibold text-foreground">{watchedCount}</span> of {videos.length}{" "}
            {videos.length === 1 ? "video" : "videos"}.
          </p>
        )}
        <div className="w-full sm:w-auto">
          <AddVideo startOpen={false} />
        </div>
      </div>

      {groups.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="No training videos yet"
          description={
            isAdmin
              ? "Upload each video to YouTube as Unlisted, then press “Add a video” and paste its link."
              : "Your owner or admin hasn't added any videos yet."
          }
        />
      ) : (
        <div className="space-y-8">
          {groups.map((g) => (
            <section key={g.section} aria-labelledby={`sec-${g.section}`}>
              <h2 id={`sec-${g.section}`} className="mb-3 text-lg font-bold">
                {g.section}
              </h2>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {g.videos.map((v) => (
                  <VideoCard key={v.id} video={v} views={views.filter((x) => x.videoId === v.id)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {isAdmin && videos.length > 0 && (
        <TeamProgress
          videos={videos.map((v) => ({ id: v.id, audience: v.audience }))}
          views={views}
        />
      )}
    </>
  );
}
