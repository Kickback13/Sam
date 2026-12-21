import { describe, expect, it } from "vitest";

import type { LetterContact } from "./letters";
import {
  createLobLetter,
  lobLetterRequest,
  lobRecipient,
  lobSender,
  MailVendorError,
  mailVendorConfig,
} from "./mail-vendor";

const lena: LetterContact = {
  id: "c1",
  name: "Lena Letter",
  firstName: "Lena",
  lastName: "Letter",
  company: "Letter Holdings",
  address: "100 Example St",
  city: "San Diego",
  state: "ca",
  zip: "92104",
  dnc: false,
  tags: [],
  roles: [],
};

describe("mail vendor (Lob)", () => {
  it("is off without a key, free in test mode, and blocks live keys without the switch", () => {
    expect(mailVendorConfig({}).mode).toBe("off");
    expect(mailVendorConfig({ LOB_API_KEY: "test_0123456789ab" }).mode).toBe("test");
    expect(mailVendorConfig({ LOB_API_KEY: "live_0123456789ab" })).toMatchObject({
      mode: "live_blocked",
      key: null,
    });
    expect(
      mailVendorConfig({ LOB_API_KEY: "live_0123456789ab", H4A_DIRECT_MAIL_LIVE: "on" }).mode,
    ).toBe("live");
    expect(mailVendorConfig({ LOB_API_KEY: "something_else_long" }).mode).toBe("off");
    expect(mailVendorConfig({ LOB_API_BASE: "http://mock/v1/" }).base).toBe("http://mock/v1");
  });

  it("builds the recipient from the contact and refuses incomplete addresses", () => {
    expect(lobRecipient(lena)).toEqual({
      name: "Lena Letter",
      company: "Letter Holdings",
      address_line1: "100 Example St",
      address_city: "San Diego",
      address_state: "CA",
      address_zip: "92104",
      address_country: "US",
    });
    expect(lobRecipient({ ...lena, city: null })).toBeNull();
    expect(lobRecipient({ ...lena, zip: "9210" })).toBeNull();
    expect(lobRecipient({ ...lena, state: "California" })).toBeNull();
  });

  it("reads the return address on one line or several", () => {
    const one = lobSender("Sam", "3683 University Ave, San Diego, CA 92104");
    expect(one).toMatchObject({
      name: "Sam",
      address_line1: "3683 University Ave",
      address_city: "San Diego",
      address_state: "CA",
      address_zip: "92104",
    });
    expect(lobSender(null, "3683 University Ave\nSan Diego, CA 92104")).toEqual({
      ...one,
      name: "Sender",
    });
    expect(lobSender("Sam", "San Diego")).toBeNull();
    expect(lobSender("Sam", null)).toBeNull();
  });

  it("posts with basic auth and explains failures", async () => {
    const req = lobLetterRequest(
      "Proof",
      lobRecipient(lena)!,
      lobSender("Sam", "1 A St, B, CA 92104")!,
      "<p>x</p>",
    );
    expect(req.address_placement).toBe("insert_blank_page");
    let auth = "";
    let sent: unknown = null;
    const ok = ((_: string, init?: RequestInit) => {
      auth = new Headers(init?.headers).get("authorization") ?? "";
      sent = JSON.parse(String(init?.body));
      return Promise.resolve(
        Response.json({
          id: "ltr_1",
          url: "https://proof/ltr_1.pdf",
          expected_delivery_date: "2026-12-28",
        }),
      );
    }) as unknown as typeof fetch;
    const cfg = mailVendorConfig({ LOB_API_KEY: "test_0123456789ab", LOB_API_BASE: "http://x/v1" });
    expect(await createLobLetter(cfg, req, ok)).toEqual({
      id: "ltr_1",
      url: "https://proof/ltr_1.pdf",
      expectedDelivery: "2026-12-28",
    });
    expect(auth).toBe(`Basic ${Buffer.from("test_0123456789ab:").toString("base64")}`);
    expect(sent).toMatchObject({ description: "Proof", use_type: "marketing" });

    const bad = (() =>
      Promise.resolve(
        Response.json({ error: { message: "address_zip is invalid" } }, { status: 422 }),
      )) as unknown as typeof fetch;
    await expect(createLobLetter(cfg, req, bad)).rejects.toThrow("address_zip is invalid");
    await expect(createLobLetter(mailVendorConfig({}), req, ok)).rejects.toBeInstanceOf(
      MailVendorError,
    );
  });
});
