import { describe, expect, it } from "vitest";
import { clientIp, trustedProxyCount } from "./client-ip";

describe("clientIp", () => {
  it("takes the address our proxy saw, not what the client claims", () => {
    // The client sent a forged first entry; our one proxy appended the real address.
    expect(clientIp("6.6.6.6, 203.0.113.9", 1)).toBe("203.0.113.9");
    expect(clientIp("203.0.113.9", 1)).toBe("203.0.113.9");
    // Two proxies (e.g. a load balancer and Caddy): the client is second from the right.
    expect(clientIp("6.6.6.6, 203.0.113.9, 10.0.0.2", 2)).toBe("203.0.113.9");
  });

  it("copes with missing headers and odd settings", () => {
    expect(clientIp(null, 1)).toBeNull();
    expect(clientIp("", 1)).toBeNull();
    expect(clientIp("203.0.113.9", 5)).toBe("203.0.113.9");
    expect(clientIp("1.1.1.1, 2.2.2.2", Number.NaN)).toBe("2.2.2.2");
  });

  it("trusts no header when nothing of ours is in front (Phase 161)", () => {
    expect(clientIp("6.6.6.6", 0)).toBeNull();
    expect(trustedProxyCount({ NODE_ENV: "development" })).toBe(0);
    expect(trustedProxyCount({ NODE_ENV: "production" })).toBe(1);
    expect(trustedProxyCount({ NODE_ENV: "production", TRUSTED_PROXY_COUNT: "0" })).toBe(0);
    expect(trustedProxyCount({ TRUSTED_PROXY_COUNT: "2" })).toBe(2);
    expect(trustedProxyCount({ TRUSTED_PROXY_COUNT: "x" })).toBe(1);
  });
});
