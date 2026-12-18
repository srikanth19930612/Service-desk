import { describe, expect, it } from "vitest";
import { clientIp, throttleKey, trustedProxyCount } from "./client-ip";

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

describe("throttleKey (SEC-32)", () => {
  it("counts IPv6 addresses by their /64, however they are written", () => {
    expect(throttleKey("2001:db8:1:2:aaaa:bbbb:cccc:dddd")).toBe("2001:db8:1:2::/64");
    expect(throttleKey("2001:DB8:1:2::1")).toBe("2001:db8:1:2::/64");
    expect(throttleKey("2001:0db8:0001:0002:0:0:0:ffff")).toBe("2001:db8:1:2::/64");
    expect(throttleKey("[2001:db8:1:2::9]")).toBe("2001:db8:1:2::/64");
    expect(throttleKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(throttleKey("2001:db8::")).toBe("2001:db8:0:0::/64");
    expect(throttleKey("::1")).toBe("0:0:0:0::/64");
    // A neighbouring /64 is another key.
    expect(throttleKey("2001:db8:1:3::1")).not.toBe(throttleKey("2001:db8:1:2::1"));
  });

  it("keeps IPv4 as it is, also when written as IPv4-mapped IPv6", () => {
    expect(throttleKey("203.0.113.9")).toBe("203.0.113.9");
    expect(throttleKey("::ffff:203.0.113.9")).toBe("203.0.113.9");
    expect(throttleKey("0:0:0:0:0:ffff:cb00:7109")).toBe("203.0.113.9");
    expect(throttleKey("64:ff9b::203.0.113.9")).toBe("64:ff9b:0:0::/64");
  });

  it("counts anything it cannot read as written", () => {
    expect(throttleKey("1:2:3")).toBe("1:2:3");
    expect(throttleKey("1::2::3")).toBe("1::2::3");
    expect(throttleKey("zz::1")).toBe("zz::1");
    expect(throttleKey("1:2:3:4:5:6:7:8:9")).toBe("1:2:3:4:5:6:7:8:9");
  });
});
