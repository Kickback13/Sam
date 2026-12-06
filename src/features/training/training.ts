import type { BusinessType } from "@/lib/nav";

/** Sections shown on the Training page, in order. "Getting started" is shared by both companies. */
export const GETTING_STARTED = "Getting started";

const SECTIONS: Record<BusinessType, string[]> = {
  real_estate: [
    GETTING_STARTED,
    "Finding deals",
    "Pipeline & contacts",
    "Properties & analysis",
    "Outreach & messages",
    "Network",
    "Connected services",
  ],
  construction: [
    GETTING_STARTED,
    "Requests & projects",
    "People & companies",
    "Schedule",
    "Outreach & messages",
    "Settings",
  ],
};

export function trainingSections(businessType: BusinessType): string[] {
  return SECTIONS[businessType] ?? [GETTING_STARTED];
}

const ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The 11-character YouTube video id from a link someone pasted, or null.
 * Accepts watch?v=, youtu.be/, /shorts/, /embed/, /live/ and youtube-nocookie links,
 * or a bare id.
 */
export function parseYouTubeId(input: string): string | null {
  const raw = input.trim();
  if (ID.test(raw)) return raw;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.split("/")[1] ?? null;
  } else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const m = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
      id = m?.[1] ?? null;
    }
  }
  return id && ID.test(id) ? id : null;
}

/** "1:45" or "105" (seconds) → 105; empty → null; anything else → NaN. */
export function parseDuration(input: string): number | null {
  const raw = input.trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  const m = raw.match(/^(?:(\d+):)?([0-5]?\d):([0-5]\d)$/);
  if (!m) return Number.NaN;
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** 105 → "1:45"; 3725 → "1:02:05". */
export function formatDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

/** Privacy-enhanced embed (no YouTube cookies until the person presses play). */
export function embedUrl(youtubeId: string): string {
  return `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0&modestbranding=1`;
}

/** Group videos by section, in the business's section order; unknown sections go last. */
export function groupBySection<T extends { section: string; position: number; title: string }>(
  videos: T[],
  businessType: BusinessType,
): { section: string; videos: T[] }[] {
  const order = trainingSections(businessType);
  const map = new Map<string, T[]>();
  for (const s of order) map.set(s, []);
  for (const v of videos) {
    const list = map.get(v.section) ?? [];
    list.push(v);
    map.set(v.section, list);
  }
  return [...map.entries()]
    .map(([section, list]) => ({
      section,
      videos: list.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title)),
    }))
    .filter((g) => g.videos.length > 0);
}
