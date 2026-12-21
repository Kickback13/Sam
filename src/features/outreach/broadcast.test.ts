import { describe, expect, it } from "vitest";

import type { AudienceContact } from "./audience";
import { planBroadcast, STOP_FOOTER, textBroadcastEnabled, withStopFooter } from "./broadcast";
import type { GateSettings } from "./compliance";

const settings: GateSettings = {
  senderName: "Sam",
  mailingAddress: "3683 University Ave",
  timeZone: "America/Los_Angeles",
  sendFrom: 8,
  sendUntil: 21,
};
const noon = new Date("2026-12-21T20:00:00Z"); // 12:00 Pacific
const night = new Date("2026-12-22T07:00:00Z"); // 23:00 Pacific

const person = (id: string, over: Partial<AudienceContact> = {}): AudienceContact => ({
  id,
  name: id,
  tags: ["owners"],
  roles: [],
  dnc: false,
  smsConsent: "written",
  smsConsentAt: "2026-01-01T00:00:00Z",
  emailOptOut: false,
  emails: [],
  phones: [{ value: `(619) 555-01${id.padStart(2, "0")}`, type: "mobile", is_primary: true }],
  ...over,
});
const none = { emails: new Set<string>(), phones: new Set<string>() };
const all = { tags: [], roles: [], network: false };

describe("withStopFooter", () => {
  it("adds the opt-out line once", () => {
    expect(withStopFooter(" Hi ")).toBe(`Hi\n\n${STOP_FOOTER}`);
    expect(withStopFooter("Hi. Text STOP to end.")).toBe("Hi. Text STOP to end.");
  });
});

describe("textBroadcastEnabled", () => {
  it("is off unless set to on", () => {
    expect(textBroadcastEnabled({})).toBe(false);
    expect(textBroadcastEnabled({ H4A_TEXT_BROADCAST: "on" })).toBe(true);
  });
});

describe("planBroadcast", () => {
  it("needs written consent and skips DNC, STOP and duplicates", () => {
    const contacts = [
      person("1"),
      person("2", { smsConsent: "express" }),
      person("3", { dnc: true }),
      person("4"),
      person("5", { phones: [{ value: "(619) 555-0101", type: "mobile", is_primary: true }] }),
      person("6", { tags: ["tenants"] }),
    ];
    const stopped = { emails: new Set<string>(), phones: new Set(["+16195550104"]) };
    const p = planBroadcast(contacts, { ...all, tags: ["owners"] }, settings, stopped, noon);
    expect(p.matched).toBe(5);
    expect(p.ready.map((r) => r.contact.id)).toEqual(["1"]);
    expect(p.duplicates).toBe(1);
    expect(p.byCode).toMatchObject({ needs_written_consent: 1, dnc: 1, sms_stopped: 1 });
  });

  it("sends nothing outside texting hours", () => {
    const p = planBroadcast([person("1")], all, settings, none, night);
    expect(p.ready).toHaveLength(0);
    expect(p.byCode.quiet_hours).toBe(1);
  });
});
