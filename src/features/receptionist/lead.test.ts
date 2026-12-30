import { describe, expect, it } from "vitest";

import { callerTypeOf, extractLead, parsePostCall } from "./elevenlabs";

describe("callerTypeOf", () => {
  it("reads the agent's words in English and Spanish", () => {
    expect(callerTypeOf("Seller")).toBe("seller");
    expect(callerTypeOf("owner wants to sell")).toBe("seller");
    expect(callerTypeOf("Vendedor")).toBe("seller");
    expect(callerTypeOf("dueño de la propiedad")).toBe("seller");
    expect(callerTypeOf("buyer / investor")).toBe("buyer");
    expect(callerTypeOf("Comprador")).toBe("buyer");
    expect(callerTypeOf("listing agent")).toBe("broker");
    expect(callerTypeOf("tenant with a repair")).toBe("tenant");
    expect(callerTypeOf("vendor invoice question")).toBe("other");
    expect(callerTypeOf(null)).toBeNull();
  });
});

describe("extractLead", () => {
  it("reads the lead fields in the object shape", () => {
    expect(
      extractLead({
        data_collection_results: {
          caller_type: { value: "seller" },
          property_address: { value: "4120 Park Blvd" },
          property_zip: { value: "CA 92103-1234" },
          property_units: { value: "about 6 units" },
          property_city: { value: "San Diego" },
        },
      }),
    ).toEqual({
      callerType: "seller",
      address: "4120 Park Blvd",
      city: "San Diego",
      zip: "92103",
      units: 6,
    });
  });
  it("reads the list shape and numeric values", () => {
    expect(
      extractLead({
        data_collection_results_list: [
          { data_collection_id: "Caller Intent", value: "Selling" },
          { data_collection_id: "address", value: "77 Elm St" },
          { data_collection_id: "units", value: 12 },
        ],
      }),
    ).toMatchObject({ callerType: "seller", address: "77 Elm St", units: 12, zip: null });
  });
  it("ignores blank answers and returns null when nothing was collected", () => {
    expect(
      extractLead({ data_collection_results: { property_address: { value: "unknown" } } }),
    ).toBeNull();
    expect(extractLead({ data_collection_results: { caller_name: { value: "Ana" } } })).toBeNull();
    expect(extractLead({})).toBeNull();
  });
  it("an address without a caller type is 'other'", () => {
    expect(
      extractLead({ data_collection_results: { property_address: { value: "1 Main St" } } }),
    ).toMatchObject({ callerType: "other", address: "1 Main St" });
  });
});

describe("parsePostCall", () => {
  it("carries the lead", () => {
    const call = parsePostCall({
      type: "post_call_transcription",
      data: {
        conversation_id: "conv-1",
        analysis: {
          data_collection_results: {
            caller_type: { value: "seller" },
            property_address: { value: "4120 Park Blvd" },
          },
        },
      },
    });
    expect(call?.lead).toMatchObject({ callerType: "seller", address: "4120 Park Blvd" });
  });
});
