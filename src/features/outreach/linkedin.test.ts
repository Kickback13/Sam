import { describe, expect, it } from "vitest";

import { LINKEDIN_LIMIT, linkedInSearchUrl, linkedInStarter, overLimit } from "./linkedin";
import { renderTemplate } from "./sequences";

describe("LinkedIn drafts", () => {
  it("opens LinkedIn's own people search for the name and company", () => {
    expect(linkedInSearchUrl({ full_name: "Ana Test", company: "Test & Co" })).toBe(
      "https://www.linkedin.com/search/results/people/?keywords=Ana%20Test%20Test%20%26%20Co",
    );
    expect(linkedInSearchUrl({ full_name: "Ana Test", company: null })).toMatch(
      /keywords=Ana%20Test$/,
    );
  });

  it("has a starter per business, and connection notes fit LinkedIn's 300 characters", () => {
    for (const b of ["real_estate", "construction"]) {
      const note = renderTemplate(linkedInStarter(b, "connect"), {
        first_name: "Alexandria",
        my_name: "Maximilian Rodriguez-Hernandez",
      });
      expect(note.length).toBeLessThanOrEqual(LINKEDIN_LIMIT.connect);
      expect(note).toContain("Hi Alexandria,");
    }
    expect(linkedInStarter("construction", "message")).toContain("AZH Builders");
    expect(linkedInStarter("real_estate", "message")).toContain("Housing4All");
  });

  it("counts characters over the limit", () => {
    expect(overLimit("x".repeat(300), "connect")).toBe(0);
    expect(overLimit("x".repeat(305), "connect")).toBe(5);
    expect(overLimit("x".repeat(305), "message")).toBe(0);
  });
});
