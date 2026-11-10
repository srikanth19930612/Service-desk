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
});
