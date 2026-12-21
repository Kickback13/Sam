import { describe, expect, it } from "vitest";

import {
  templateInputSchema,
  templatesFor,
  tokenDiff,
  tokensIn,
  type OutreachTemplate,
} from "./templates";

describe("templateInputSchema", () => {
  it("keeps a subject only on email templates", () => {
    const email = templateInputSchema.parse({
      name: " Intro ",
      channel: "email",
      subject: " Hi ",
      body: "x",
    });
    expect(email).toMatchObject({ name: "Intro", subject: "Hi" });
    const text = templateInputSchema.parse({ name: "T", channel: "sms", subject: "Hi", body: "x" });
    expect(text.subject).toBeNull();
  });

  it("enforces the per-channel length", () => {
    const r = templateInputSchema.safeParse({ name: "T", channel: "sms", body: "x".repeat(1601) });
    expect(r.success).toBe(false);
    expect(
      templateInputSchema.safeParse({ name: "T", channel: "letter", body: "x".repeat(1601) })
        .success,
    ).toBe(true);
  });
});

describe("merge-field check", () => {
  it("lists tokens in order", () => {
    expect(tokensIn("Hi {first_name}, I'm {my_name}. {first_name}!")).toEqual([
      "{first_name}",
      "{my_name}",
      "{first_name}",
    ]);
  });

  it("flags dropped and invented tokens", () => {
    expect(
      tokenDiff("Hi {first_name} from {my_name}", "Hello {first_name}, {my_name} here"),
    ).toEqual({
      missing: [],
      added: [],
    });
    expect(tokenDiff("Hi {first_name}", "Hello {full_name}")).toEqual({
      missing: ["{first_name}"],
      added: ["{full_name}"],
    });
  });
});

describe("templatesFor", () => {
  const t = (
    name: string,
    channel: OutreachTemplate["channel"],
    archivedAt: string | null = null,
  ) =>
    ({
      id: name,
      name,
      channel,
      subject: null,
      body: "b",
      archivedAt,
      updatedAt: "",
    }) as OutreachTemplate;
  it("returns active templates for the channel, by name", () => {
    const list = [
      t("b", "letter"),
      t("a", "letter"),
      t("c", "sms"),
      t("d", "letter", "2026-01-01"),
    ];
    expect(templatesFor(list, "letter").map((x) => x.name)).toEqual(["a", "b"]);
  });
});
