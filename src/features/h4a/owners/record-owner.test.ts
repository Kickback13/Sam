import { describe, expect, it } from "vitest";

import { classifyOwner, ilikeExact, recordOwner, splitAddress, tidyName } from "./record-owner";

describe("owner of record", () => {
  it("tidies all-caps names only", () => {
    expect(tidyName("JOHN  O'BRIEN-SMITH")).toBe("John O'Brien-Smith");
    expect(tidyName("McDonald Holdings")).toBe("McDonald Holdings");
    expect(tidyName("ROE HOLDINGS LLC")).toBe("Roe Holdings LLC");
    expect(tidyName("JOHN SMITH III")).toBe("John Smith III");
  });

  it("tells people from entities, preferring RentCast's own type", () => {
    expect(classifyOwner("EXAMPLE FAMILY TRUST")).toEqual({
      kind: "entity",
      name: "Example Family Trust",
    });
    expect(classifyOwner("Park Ave Holdings LLC")).toMatchObject({ kind: "entity" });
    expect(classifyOwner("Mesa Partners, L.P.")).toMatchObject({ kind: "entity" });
    expect(classifyOwner("Jane Doe", "Organization")).toMatchObject({ kind: "entity" });
    expect(classifyOwner("Grant Trust", "Individual")).toMatchObject({ kind: "person" });
    expect(classifyOwner("John Smith")).toEqual({
      kind: "person",
      name: "John Smith",
      firstName: "John",
      lastName: "Smith",
    });
    expect(classifyOwner("SMITH, JOHN A")).toMatchObject({
      name: "John A Smith",
      firstName: "John A",
      lastName: "Smith",
    });
    expect(classifyOwner("Cher")).toMatchObject({ firstName: "Cher", lastName: null });
    expect(classifyOwner("   ")).toBeNull();
  });

  it("reads the first owner and the mailing address from the record", () => {
    const r = recordOwner({
      owner: {
        names: ["JOHN SMITH", "MARY SMITH"],
        type: "Individual",
        mailingAddress: {
          addressLine1: "PO Box 100",
          city: "La Jolla",
          state: "CA",
          zipCode: "92037",
        },
      },
    });
    expect(r).toEqual({
      owner: { kind: "person", name: "John Smith", firstName: "John", lastName: "Smith" },
      others: ["Mary Smith"],
      mailing: { address: "PO Box 100", city: "La Jolla", state: "CA", zip: "92037" },
    });
    expect(recordOwner({ owner: { names: [] } })).toBeNull();
    expect(recordOwner({})).toBeNull();
  });

  it("splits a one-line mailing address, keeping odd ones whole", () => {
    expect(splitAddress("PO Box 100, La Jolla, CA 92037")).toEqual({
      address: "PO Box 100",
      city: "La Jolla",
      state: "CA",
      zip: "92037",
    });
    expect(splitAddress("1 Main St Unit 4, San Diego, ca 92104-1234")).toMatchObject({
      address: "1 Main St Unit 4",
      state: "CA",
      zip: "92104-1234",
    });
    expect(splitAddress("Somewhere abroad")).toEqual({
      address: "Somewhere abroad",
      city: null,
      state: null,
      zip: null,
    });
    expect(
      recordOwner({
        owner: {
          names: ["A B"],
          mailingAddress: { formattedAddress: "PO Box 1, Vista, CA 92083" },
        },
      })?.mailing.city,
    ).toBe("Vista");
  });

  it("escapes ilike wildcards", () => {
    expect(ilikeExact("100%_Owner\\")).toBe("100\\%\\_Owner\\\\");
  });
});
