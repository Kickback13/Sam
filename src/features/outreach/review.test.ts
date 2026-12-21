import { describe, expect, it } from "vitest";

import {
  isReviewUrl,
  reviewDraft,
  reviewMailto,
  reviewSmsLink,
  reviewSubject,
  REVIEW_TEXT_LIMIT,
} from "./review";

const LINK = "https://g.page/r/EXAMPLE/review";

describe("reviewDraft", () => {
  it("fills the person, the sender and the review link for each business", () => {
    const h4a = reviewDraft("real_estate", "text", { first_name: "Ana", my_name: "Sam" }, LINK);
    expect(h4a).toBe(
      `Hi Ana, it's Sam with Housing4All. Thanks for working with us! If you have a minute, a Google review would mean a lot: ${LINK}`,
    );
    const azh = reviewDraft("construction", "email", { first_name: "Bo", my_name: "Sam" }, LINK);
    expect(azh).toContain("Thank you for choosing AZH Builders.");
    expect(azh).toContain(`\n\n${LINK}\n\n`);
    expect(azh).not.toMatch(/\{[a-z_]+\}/);
  });
  it("tidies a missing first name instead of leaving a gap", () => {
    expect(reviewDraft("real_estate", "text", { my_name: "Sam" }, LINK)).toMatch(/^Hi, it's Sam/);
  });
  it("keeps the starter texts short enough to send", () => {
    for (const b of ["real_estate", "construction"]) {
      const long = reviewDraft(
        b,
        "text",
        { first_name: "x".repeat(40), my_name: "y".repeat(40) },
        LINK,
      );
      expect(long.length).toBeLessThan(REVIEW_TEXT_LIMIT);
    }
  });
  it("has a subject per business", () => {
    expect(reviewSubject("construction")).toContain("AZH Builders");
    expect(reviewSubject("real_estate")).toContain("Housing4All");
  });
});

describe("links", () => {
  it("encodes the email so the message can't break out of the link", () => {
    const href = reviewMailto("ana@example.com", "A & B", "Line 1\nLine 2 ?&=");
    expect(href).toBe(
      "mailto:ana%40example.com?subject=A%20%26%20B&body=Line%201%0ALine%202%20%3F%26%3D",
    );
  });
  it("builds a texting link with the body encoded", () => {
    expect(reviewSmsLink("+16195550100", "Hi & thanks")).toBe(
      "sms:+16195550100?&body=Hi%20%26%20thanks",
    );
  });
  it("accepts only https links without spaces, up to 500 characters", () => {
    expect(isReviewUrl(LINK)).toBe(true);
    expect(isReviewUrl("http://g.page/r/x")).toBe(false);
    expect(isReviewUrl("https://g.page/r/x y")).toBe(false);
    expect(isReviewUrl(`https://g.page/${"x".repeat(490)}`)).toBe(false);
    expect(isReviewUrl("javascript:alert(1)")).toBe(false);
  });
});
