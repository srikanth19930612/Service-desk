import { describe, expect, it } from "vitest";
import { authResultsHeaders, senderAuthOf, senderRefusal } from "./sender-auth";

// Shaped like the headers Microsoft 365 and a typical MTA add (addresses are examples).
const M365_PASS = "spf=pass (sender IP is 203.0.113.9) smtp.mailfrom=contoso.com; dkim=pass (signature was verified) header.d=contoso.com;dmarc=pass action=none header.from=contoso.com;compauth=pass reason=100";
const M365_FAIL = "spf=fail (sender IP is 198.51.100.7) smtp.mailfrom=contoso.com; dkim=none (message not signed) header.d=none;dmarc=fail action=quarantine header.from=contoso.com;compauth=fail reason=000";
const MX_PASS = "mx.example.net; dkim=pass header.d=fabrikam.com; spf=pass smtp.mailfrom=fabrikam.com";

describe("senderAuthOf (Phase 161, SEC-02)", () => {
  it("reads Microsoft 365's verdict", () => {
    expect(senderAuthOf([M365_PASS])).toBe("pass");
    expect(senderAuthOf([M365_FAIL])).toBe("fail");
    expect(senderAuthOf(["spf=none; dkim=none; dmarc=bestguesspass action=none header.from=x.com"])).toBe("pass");
    // Forwarded mail: DMARC fails, but Microsoft's composite verdict passes it, and that decides.
    expect(senderAuthOf(["spf=fail smtp.mailfrom=x.com; dkim=none; dmarc=fail action=none header.from=x.com;compauth=pass reason=130"])).toBe("pass");
  });

  it("falls back to DKIM and SPF without DMARC, and proves nothing on softfail or none", () => {
    expect(senderAuthOf([MX_PASS])).toBe("pass");
    expect(senderAuthOf(["mx.example.net; spf=fail smtp.mailfrom=x.com"])).toBe("fail");
    expect(senderAuthOf(["mx.example.net; dkim=fail header.d=x.com; spf=pass smtp.mailfrom=x.com"])).toBe("pass");
    expect(senderAuthOf(["mx.example.net; spf=softfail smtp.mailfrom=x.com"])).toBe("none");
    expect(senderAuthOf(["mx.example.net; none"])).toBe("none");
    expect(senderAuthOf([])).toBe("none");
  });

  it("counts only the top header, or the trusted server's, never one the sender added below", () => {
    // A forger adds a passing header; the receiving server's own (on top) says fail.
    expect(senderAuthOf([M365_FAIL, "dmarc=pass"])).toBe("fail");
    // With a trusted server named, its header counts even when another sits above it.
    expect(senderAuthOf(["relay.example; dmarc=pass", "mx.example.net; dmarc=fail"], "MX.example.net")).toBe("fail");
    // And a forged header that names no trusted server proves nothing.
    expect(senderAuthOf(["evil.example; dmarc=pass"], "mx.example.net")).toBe("none");
  });

  it("takes the headers from mailparser's raw lines, top first, unfolded", () => {
    const lines = [
      { key: "received", line: "Received: from a" },
      { key: "authentication-results", line: "Authentication-Results: mx.example.net;\r\n dkim=pass header.d=x.com" },
      { key: "authentication-results", line: "Authentication-Results: other; dmarc=fail" },
    ];
    expect(authResultsHeaders(lines)).toEqual(["mx.example.net; dkim=pass header.d=x.com", "other; dmarc=fail"]);
  });
});

describe("senderRefusal", () => {
  it("follows the desk's check", () => {
    expect(senderRefusal("fail", "failed")).toMatch(/forged/);
    expect(senderRefusal("none", "failed")).toBeNull();
    expect(senderRefusal("pass", "failed")).toBeNull();
    expect(senderRefusal("none", "unverified")).toMatch(/could not be verified/);
    expect(senderRefusal("pass", "unverified")).toBeNull();
    expect(senderRefusal("fail", "off")).toBeNull();
  });
});
