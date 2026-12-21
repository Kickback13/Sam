import { describe, expect, it } from "vitest";

import {
  mailingLines,
  planLetters,
  renderLabelsDocument,
  renderLettersDocument,
  returnAddressLines,
  type LetterContact,
} from "./letters";

const c = (over: Partial<LetterContact> = {}): LetterContact => ({
  id: "c1",
  name: "Ana Test",
  firstName: "Ana",
  lastName: "Test",
  company: null,
  address: "100 Example St",
  city: "San Diego",
  state: "CA",
  zip: "92104",
  dnc: false,
  tags: ["owner"],
  roles: ["owner"],
  ...over,
});

const ALL = { tags: [], roles: [], network: false };

describe("mailingLines", () => {
  it("builds a US address block, with the company when it differs", () => {
    expect(mailingLines(c())).toEqual(["Ana Test", "100 Example St", "San Diego, CA 92104"]);
    expect(mailingLines(c({ company: "Test LLC" }))).toEqual([
      "Ana Test",
      "Test LLC",
      "100 Example St",
      "San Diego, CA 92104",
    ]);
  });

  it("needs a street and a ZIP (or city + state)", () => {
    expect(mailingLines(c({ address: null }))).toBeNull();
    expect(mailingLines(c({ zip: null, state: null }))).toBeNull();
    expect(mailingLines(c({ city: null, state: null }))).toEqual([
      "Ana Test",
      "100 Example St",
      "92104",
    ]);
  });
});

describe("planLetters", () => {
  it("skips do-not-contact and missing addresses, with the reason", () => {
    const plan = planLetters(
      [c(), c({ id: "c2", dnc: true }), c({ id: "c3", address: "" }), c({ id: "c4", tags: [] })],
      { ...ALL, tags: ["owner"] },
    );
    expect(plan.matched).toBe(3);
    expect(plan.ready.map((r) => r.id)).toEqual(["c1"]);
    expect(plan.skipped.map((s) => [s.contact.id, s.reason])).toEqual([
      ["c2", "dnc"],
      ["c3", "no_address"],
    ]);
  });
});

describe("returnAddressLines", () => {
  it("splits one line into street and city, and keeps typed line breaks", () => {
    expect(returnAddressLines("3683 University Ave, San Diego, CA 92104")).toEqual([
      "3683 University Ave",
      "San Diego, CA 92104",
    ]);
    expect(returnAddressLines("PO Box 1\nSan Diego CA")).toEqual(["PO Box 1", "San Diego CA"]);
    expect(returnAddressLines(null)).toEqual([]);
  });
});

describe("renderLettersDocument", () => {
  const doc = (
    recipients: LetterContact[],
    body = "Dear {first_name},\n\nHello <b>{company}</b>.",
  ) =>
    renderLettersDocument({
      title: "Owner letter",
      body,
      signOff: "Sincerely,\n{my_name}",
      senderName: "Sender Name",
      returnAddress: "3683 University Ave, San Diego, CA 92104",
      date: "December 21, 2026",
      recipients,
    });

  it("makes one personalised page per person, escaped", () => {
    const html = doc([c(), c({ id: "c2", name: "Bo Test", firstName: "Bo", company: "Bo & Co" })]);
    expect(html.match(/class="letter"/g)).toHaveLength(2);
    expect(html).toContain("Dear Ana,");
    expect(html).toContain("Dear Bo,");
    expect(html).toContain("Hello &lt;b&gt;Bo &amp; Co&lt;/b&gt;.");
    expect(html).not.toContain("<b>");
    expect(html).toContain("Sender Name<br>3683 University Ave<br>San Diego, CA 92104");
    expect(html).toContain("Sincerely,<br>Sender Name");
    expect(html).toContain("page-break-after: always");
  });

  it("tidies a missing merge field", () => {
    expect(doc([c()], "Hi {first_name} {company}, thanks.")).toContain("<p>Hi Ana, thanks.</p>");
  });
});

describe("renderLabelsDocument", () => {
  it("puts 30 labels on a sheet", () => {
    const many = Array.from({ length: 31 }, (_, i) => c({ id: `c${i}`, name: `Person ${i}` }));
    const html = renderLabelsDocument("Labels", many);
    expect(html.match(/class="sheet"/g)).toHaveLength(2);
    expect(html.match(/class="label"/g)).toHaveLength(31);
  });
});
