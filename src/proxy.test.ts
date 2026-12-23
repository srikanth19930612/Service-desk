// The proxy's security headers: HSTS only when the desk is served over https (SEC-06, Phase 165).
import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

const before = process.env.APP_URL;
afterEach(() => {
  process.env.APP_URL = before;
});

const signedIn = (url: string) => new NextRequest(url, { headers: { cookie: "sd_session=x" } });

describe("proxy security headers", () => {
  it("sends HSTS and upgrades requests when APP_URL is https", () => {
    process.env.APP_URL = "https://desk.example.com";
    const res = proxy(signedIn("https://desk.example.com/requests"));
    expect(res.headers.get("Strict-Transport-Security")).toBe("max-age=31536000; includeSubDomains");
    expect(res.headers.get("Content-Security-Policy")).toContain("upgrade-insecure-requests");
  });

  it("sends no HSTS over plain http, where it would lock browsers out", () => {
    process.env.APP_URL = "http://servicedesk.localhost";
    const res = proxy(signedIn("http://servicedesk.localhost/requests"));
    expect(res.headers.get("Strict-Transport-Security")).toBeNull();
    expect(res.headers.get("Content-Security-Policy")).not.toContain("upgrade-insecure-requests");
  });

  it("sends HSTS on the redirect to sign-in as well", () => {
    process.env.APP_URL = "https://desk.example.com";
    const res = proxy(new NextRequest("https://desk.example.com/requests"));
    expect(res.status).toBe(307);
    expect(res.headers.get("Strict-Transport-Security")).not.toBeNull();
  });

  it("lets anyone read the security contact file, and nothing else under .well-known (Phase 416)", () => {
    process.env.APP_URL = "https://desk.example.com";
    expect(proxy(new NextRequest("https://desk.example.com/.well-known/security.txt")).status).toBe(200);
    expect(proxy(new NextRequest("https://desk.example.com/.well-known/other")).status).toBe(307);
  });
});

// Security review 2026-12-12, SEC-19: the proxy marks each request with its area, for requireUser().
describe("proxy area header", () => {
  const areaSent = (url: string, sent?: string) => {
    const headers: Record<string, string> = { cookie: "sd_session=x" };
    if (sent) headers["x-sd-area"] = sent;
    return proxy(new NextRequest(url, { headers })).headers.get("x-middleware-request-x-sd-area");
  };

  it("marks console addresses, request pages and Setup included", () => {
    expect(areaSent("http://desk.test/requests/42")).toBe("console");
    expect(areaSent("http://desk.test/admin/two-factor")).toBe("console");
    expect(areaSent("http://desk.test/")).toBe("console");
  });

  it("marks the portal, approvals and the rest as outside the console", () => {
    for (const path of ["/portal/requests/42", "/approvals", "/account", "/api/requests", "/print/x", "/wall"]) {
      expect(areaSent(`http://desk.test${path}`)).toBe("other");
    }
  });

  it("replaces a value the browser sent", () => {
    expect(areaSent("http://desk.test/requests/42", "other")).toBe("console");
  });
});
