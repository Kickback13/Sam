import { describe, expect, it } from "vitest";

import {
  embedSnippet,
  publicWebFormSchema,
  sellerConsentText,
  webFormPath,
  webFormSettingsSchema,
} from "./forms";

const seller = {
  form: "seller" as const,
  slug: "housing4all",
  name: "Pat Seller",
  phone: "(619) 555-0101",
  propertyAddress: "123 Main St, San Diego",
};

describe("public web form schema", () => {
  it("accepts a minimal seller lead and normalizes empties to null", () => {
    const r = publicWebFormSchema.safeParse({ ...seller, email: "", units: "", timeline: "" });
    expect(r.success).toBe(true);
    if (!r.success || r.data.form !== "seller") return;
    expect(r.data.email).toBeNull();
    expect(r.data.units).toBeNull();
    expect(r.data.timeline).toBeUndefined();
    expect(r.data.smsConsent).toBe(false);
  });

  it("requires the property address and a US phone", () => {
    const r = publicWebFormSchema.safeParse({ ...seller, propertyAddress: " ", phone: "12345" });
    expect(r.success).toBe(false);
    const paths = r.error?.issues.map((i) => i.path.join("."));
    expect(paths).toContain("propertyAddress");
    expect(paths).toContain("phone");
  });

  it("checks units and email", () => {
    expect(publicWebFormSchema.safeParse({ ...seller, units: "0" }).success).toBe(false);
    expect(publicWebFormSchema.safeParse({ ...seller, units: "2.5" }).success).toBe(false);
    expect(publicWebFormSchema.safeParse({ ...seller, units: "12" }).success).toBe(true);
    expect(publicWebFormSchema.safeParse({ ...seller, email: "nope" }).success).toBe(false);
  });

  it("accepts a job application with a position", () => {
    const r = publicWebFormSchema.safeParse({
      form: "job_application",
      slug: "azh-builders",
      name: "Sam Applicant",
      phone: "760-555-0104",
      position: "Framer",
      experienceYears: "5",
    });
    expect(r.success).toBe(true);
    if (r.success && r.data.form === "job_application") expect(r.data.experienceYears).toBe(5);
    expect(
      publicWebFormSchema.safeParse({
        form: "job_application",
        slug: "azh-builders",
        name: "Sam",
        phone: "760-555-0104",
        position: "",
      }).success,
    ).toBe(false);
  });

  it("refuses an unsafe slug", () => {
    expect(publicWebFormSchema.safeParse({ ...seller, slug: "../x" }).success).toBe(false);
  });
});

describe("settings schema", () => {
  it("splits, trims and dedupes positions", () => {
    const r = webFormSettingsSchema.parse({
      workspaceId: "00000000-0000-4000-8000-000000000001",
      enabled: true,
      intro: "  ",
      positions: "Framer\n Painter \n\nFramer",
    });
    expect(r.positions).toEqual(["Framer", "Painter"]);
    expect(r.intro).toBeNull();
  });

  it("needs at least one position", () => {
    expect(
      webFormSettingsSchema.safeParse({
        workspaceId: "00000000-0000-4000-8000-000000000001",
        enabled: true,
        intro: "",
        positions: "\n",
      }).success,
    ).toBe(false);
  });
});

describe("helpers", () => {
  it("builds the consent sentence from the business name", () => {
    expect(sellerConsentText("Housing4All")).toMatch(/^Yes, Housing4All may send me text messages/);
    expect(sellerConsentText("Housing4All")).toContain("Reply STOP to opt out");
    expect(sellerConsentText(" ")).toMatch(/^Yes, This business/);
  });

  it("builds paths and the embed snippet", () => {
    expect(webFormPath("h4a")).toBe("/f/h4a");
    expect(webFormPath("h4a", true)).toBe("/f/h4a/embed");
    const s = embedSnippet("https://sams4all.com", "h4a", "seller");
    expect(s).toContain('src="https://sams4all.com/f/h4a/embed"');
    expect(s).toContain('title="Sell your property"');
  });
});
