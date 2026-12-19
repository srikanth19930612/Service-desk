import { describe, expect, it } from "vitest";
import { badSetupAddresses, setupAllowedFrom, setupLimited } from "./setup-address";

const env = { SETUP_ALLOWED_ADDRESSES: " 203.0.113.7, 198.51.100.0/24 ,2001:db8:12::/48" };

describe("the addresses Setup opens from (SEC-37)", () => {
  it("are anywhere when none is listed, an unknown address included", () => {
    for (const e of [{}, { SETUP_ALLOWED_ADDRESSES: "" }, { SETUP_ALLOWED_ADDRESSES: " , " }]) {
      expect(setupLimited(e)).toBe(false);
      expect(setupAllowedFrom("192.0.2.1", e)).toBe(true);
      expect(setupAllowedFrom(null, e)).toBe(true);
    }
  });

  it("are the listed addresses and ranges, however they are written", () => {
    for (const ip of ["203.0.113.7", "198.51.100.200", "::ffff:203.0.113.7", "::ffff:c633:6401", "2001:db8:12:34::5", "[2001:db8:12::1]"]) expect(setupAllowedFrom(ip, env), ip).toBe(true);
    for (const ip of ["203.0.113.8", "198.51.101.1", "::ffff:203.0.113.8", "2001:db8:13::1", "", "unknown", null]) expect(setupAllowedFrom(ip, env), String(ip)).toBe(false);
  });

  it("must be readable: a wrong entry is named, and allows nobody", () => {
    expect(badSetupAddresses(env)).toEqual([]);
    const wrong = ["office", "203.0.113", "203.0.113.0/33", "203.0.113.0/", "0.0.0.0/0", "::/0", "2001:db8::/129", "10.0.0.0/8/8", "203.0.113.1-9"];
    expect(badSetupAddresses({ SETUP_ALLOWED_ADDRESSES: wrong.join(",") })).toEqual(wrong);
    expect(setupAllowedFrom("203.0.113.1", { SETUP_ALLOWED_ADDRESSES: "office" })).toBe(false);
  });
});
