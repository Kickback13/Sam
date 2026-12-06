import { describe, expect, it } from "vitest";

import {
  embedUrl,
  formatDuration,
  GETTING_STARTED,
  groupBySection,
  parseDuration,
  parseYouTubeId,
  trainingSections,
} from "./training";

describe("parseYouTubeId", () => {
  const id = "dQw4w9WgXcQ";
  it.each([
    [id],
    [`https://www.youtube.com/watch?v=${id}`],
    [`https://youtube.com/watch?v=${id}&t=42s`],
    [`https://m.youtube.com/watch?feature=share&v=${id}`],
    [`https://youtu.be/${id}`],
    [`https://youtu.be/${id}?si=abc123`],
    [`youtu.be/${id}`],
    [`https://www.youtube.com/shorts/${id}`],
    [`https://www.youtube.com/embed/${id}`],
    [`https://www.youtube-nocookie.com/embed/${id}?rel=0`],
    [`https://www.youtube.com/live/${id}`],
    [`  https://www.youtube.com/watch?v=${id}  `],
  ])("reads %s", (input) => {
    expect(parseYouTubeId(input)).toBe(id);
  });

  it.each([
    [""],
    ["not a link"],
    ["https://vimeo.com/123456789"],
    ["https://example.com/watch?v=dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?v=short"],
    ["https://www.youtube.com/channel/UC1234567890"],
    ["https://youtu.be/"],
  ])("refuses %s", (input) => {
    expect(parseYouTubeId(input)).toBeNull();
  });
});

describe("durations", () => {
  it("parses minutes:seconds, hours and bare seconds", () => {
    expect(parseDuration("1:45")).toBe(105);
    expect(parseDuration("0:59")).toBe(59);
    expect(parseDuration("1:02:05")).toBe(3725);
    expect(parseDuration("90")).toBe(90);
    expect(parseDuration("")).toBeNull();
    expect(parseDuration("1:75")).toBeNaN();
    expect(parseDuration("abc")).toBeNaN();
  });
  it("formats", () => {
    expect(formatDuration(105)).toBe("1:45");
    expect(formatDuration(59)).toBe("0:59");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(null)).toBeNull();
    expect(formatDuration(0)).toBeNull();
  });
});

describe("sections", () => {
  it("both companies start with Getting started, then their own", () => {
    expect(trainingSections("real_estate")[0]).toBe(GETTING_STARTED);
    expect(trainingSections("construction")[0]).toBe(GETTING_STARTED);
    expect(trainingSections("construction")).toContain("Requests & projects");
    expect(trainingSections("real_estate")).toContain("Finding deals");
    expect(trainingSections("real_estate")).not.toContain("Requests & projects");
  });

  it("groups in section order, sorts by position, puts unknown sections last, drops empty ones", () => {
    const v = (section: string, position: number, title: string) => ({ section, position, title });
    const groups = groupBySection(
      [
        v("Old section", 0, "Z"),
        v("Requests & projects", 2, "B"),
        v(GETTING_STARTED, 0, "Sign in"),
        v("Requests & projects", 1, "A"),
      ],
      "construction",
    );
    expect(groups.map((g) => g.section)).toEqual([
      GETTING_STARTED,
      "Requests & projects",
      "Old section",
    ]);
    expect(groups[1].videos.map((x) => x.title)).toEqual(["A", "B"]);
  });

  it("embeds without YouTube cookies", () => {
    expect(embedUrl("dQw4w9WgXcQ")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1",
    );
  });
});
