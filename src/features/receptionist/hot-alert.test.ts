import { describe, expect, it } from "vitest";

import { composeHotAlertSms, hotReason, type HotAlertClaim } from "./hot-alert";

const claim: HotAlertClaim = {
  status: "ready",
  workspace_name: "Housing4All",
  workspace_slug: "housing4all",
  recipients: ["+15593490869"],
  sms_from: "+19412190121",
  sms_service: null,
  caller_name: "Uma Urgent",
  from_number: "+16195550401",
  summary: "Tenant reports water flooding the unit right now.",
  route_name: "Property management",
  deal_id: null,
};

describe("hotReason", () => {
  it("flags urgent words in the summary or what the caller said", () => {
    expect(
      hotReason({ summary: "Water is flooding the unit", callerText: "", sellerLead: false }),
    ).toBe("urgent");
    expect(hotReason({ summary: null, callerText: "es una emergencia", sellerLead: false })).toBe(
      "urgent",
    );
  });
  it("flags a seller lead, and both together", () => {
    expect(hotReason({ summary: "Owner may sell", callerText: "", sellerLead: true })).toBe(
      "seller",
    );
    expect(
      hotReason({ summary: "Urgent: wants to sell now", callerText: "", sellerLead: true }),
    ).toBe("urgent_seller");
  });
  it("leaves an ordinary call alone", () => {
    expect(
      hotReason({ summary: "Asked about office hours", callerText: "hi", sellerLead: false }),
    ).toBeNull();
  });
});

describe("composeHotAlertSms", () => {
  it("says who, why, the route, a summary and links to the call log", () => {
    const body = composeHotAlertSms(claim, "urgent", "https://sams4all.com");
    expect(body).toContain("Housing4All: Possibly urgent call — Uma Urgent, (619) 555-0401.");
    expect(body).toContain("Route: Property management.");
    expect(body).toContain('"Tenant reports water flooding');
    expect(body.endsWith(" https://sams4all.com/w/housing4all/receptionist")).toBe(true);
    expect(body.length).toBeLessThanOrEqual(306);
  });
  it("links to the deal for a seller lead and clips a long summary", () => {
    const body = composeHotAlertSms(
      { ...claim, caller_name: null, route_name: null, deal_id: "d1", summary: "x ".repeat(400) },
      "seller",
      "https://sams4all.com",
    );
    expect(body).toContain("Seller lead — (619) 555-0401.");
    expect(body).toContain("…");
    expect(body.endsWith("/w/housing4all/pipeline?deal=d1")).toBe(true);
    expect(body.length).toBeLessThanOrEqual(306);
  });
  it("works without a site address", () => {
    expect(composeHotAlertSms(claim, "urgent", null)).not.toContain("http");
  });
});
