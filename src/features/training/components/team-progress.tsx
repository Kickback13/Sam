"use client";

import { useWorkspace } from "@/components/shell/workspace-provider";

import type { TrainingView } from "../server/queries";

/** Owners/admins: how many of the videos each person has marked watched. */
export function TeamProgress({
  videos,
  views,
}: {
  videos: { id: string; audience: "everyone" | "admins" }[];
  views: TrainingView[];
}) {
  const ws = useWorkspace();
  const ids = new Set(videos.map((v) => v.id));
  const rows = ws.members.map((m) => {
    const isAdmin = m.role === "owner" || m.role === "admin";
    // Agents and viewers can't see admins-only videos, so they aren't counted against them.
    const total = videos.filter((v) => isAdmin || v.audience === "everyone").length;
    const done = new Set(
      views.filter((v) => v.userId === m.id && ids.has(v.videoId)).map((v) => v.videoId),
    );
    const count = videos.filter(
      (v) => done.has(v.id) && (isAdmin || v.audience === "everyone"),
    ).length;
    return { id: m.id, name: m.name, role: m.role, count, total };
  });
  return (
    <section className="mt-10" aria-labelledby="team-progress" data-testid="training-team">
      <h2 id="team-progress" className="mb-3 text-lg font-bold">
        Team progress
      </h2>
      <ul className="divide-y rounded-xl border bg-card">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
            <span className="min-w-0">
              <span className="font-semibold">{r.name}</span>{" "}
              <span className="text-muted-foreground capitalize">· {r.role}</span>
            </span>
            <span className={r.count === r.total ? "font-semibold" : "text-muted-foreground"}>
              {r.count} of {r.total}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
