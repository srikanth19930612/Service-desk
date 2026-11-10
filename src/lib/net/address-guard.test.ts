import { describe, expect, it } from "vitest";
import { addressVerdict, allowedInternal, guardedLookup, hostError, INTERNAL_ADDRESS_MESSAGE, MAIL_HOST_MESSAGE, mailHostError, OWN_ADDRESS_MESSAGE } from "./address-guard";

describe("addressVerdict (Phase 161, SEC-01)", () => {
  it("knows this server's own addresses, written every way", () => {
    for (const ip of ["127.0.0.1", "127.8.9.10", "0.0.0.0", "::1", "[::1]", "::", "::ffff:127.0.0.1", "[::ffff:7f00:1]", "::ffff:0:7f00:1"]) expect(addressVerdict(ip), ip).toBe("own");
  });

  it("knows the internal network", () => {
    for (const ip of ["10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "224.0.0.1", "255.255.255.255", "fd00::1", "fe80::1", "::ffff:10.1.2.3", "::ffff:a9fe:a9fe"]) expect(addressVerdict(ip), ip).toBe("internal");
  });

  it("lets public addresses and names through", () => {
    for (const ip of ["8.8.8.8", "172.32.0.1", "203.0.113.9", "2606:4700::1111", "hooks.example.com"]) expect(addressVerdict(ip), ip).toBeNull();
  });
});

describe("hostError", () => {
  it("refuses local names and internal literals before any lookup", () => {
    expect(hostError("localhost")).toBe(OWN_ADDRESS_MESSAGE);
    expect(hostError("app.localhost")).toBe(OWN_ADDRESS_MESSAGE);
    expect(hostError("[::ffff:7f00:1]")).toBe(OWN_ADDRESS_MESSAGE);
    expect(hostError("10.0.0.5")).toBe(INTERNAL_ADDRESS_MESSAGE);
    expect(hostError("hooks.example.com")).toBeNull();
  });

  it("allows what the server configuration lists, and nothing more", () => {
    const env = { WEBHOOK_ALLOWED_HOSTS: "intranet.example, 10.20.0.0/16 ,192.168.5.5" };
    expect(hostError("10.20.3.4", env)).toBeNull();
    expect(hostError("192.168.5.5", env)).toBeNull();
    expect(hostError("10.21.0.1", env)).toBe(INTERNAL_ADDRESS_MESSAGE);
    expect(hostError("INTRANET.example", env)).toBeNull();
    const allow = allowedInternal(env);
    expect(allow.address("::ffff:10.20.0.9")).toBe(true);
    expect(allow.host("other.example")).toBe(false);
  });
});

describe("guardedLookup", () => {
  const resolve = (host: string, all: boolean, env = {}) =>
    new Promise<{ err: Error | null; address: unknown }>((done) => guardedLookup(env)(host, { all }, (err, address) => done({ err, address })));

  it("refuses a name that resolves to this server, whatever the form of the call", async () => {
    for (const all of [true, false]) {
      const r = await resolve("localhost", all);
      expect(r.err?.message).toBe(OWN_ADDRESS_MESSAGE);
    }
  });

  it("resolves an allowed name as usual", async () => {
    const r = await resolve("localhost", true, { WEBHOOK_ALLOWED_HOSTS: "localhost" });
    expect(r.err).toBeNull();
    expect(Array.isArray(r.address) && r.address.length).toBeTruthy();
  });
});

describe("mailHostError (Phase 165, SEC-16)", () => {
  const prod = { NODE_ENV: "production" };

  it("lets a mail server be on the internal network, but not this machine or link-local", async () => {
    for (const host of ["10.0.0.25", "192.168.1.10", "172.16.4.4", "fd00::25", "203.0.113.7"]) expect(await mailHostError(host, prod), host).toBeNull();
    for (const host of ["127.0.0.1", "::1", "[::ffff:127.0.0.1]", "0.0.0.0", "169.254.169.254", "fe80::1", "localhost", "mail.localhost"]) {
      expect(await mailHostError(host, prod), host).toBe(MAIL_HOST_MESSAGE);
    }
  });

  it("checks names, and leaves an unknown name to the connection test", async () => {
    expect(await mailHostError("LOCALHOST", prod)).toBe(MAIL_HOST_MESSAGE);
    expect(await mailHostError("no-such-host.invalid", prod)).toBeNull();
  });

  it("allows what the server configuration allows, and anything outside production", async () => {
    expect(await mailHostError("127.0.0.1", { ...prod, WEBHOOK_ALLOWED_HOSTS: "127.0.0.1" })).toBeNull();
    expect(await mailHostError("localhost", { ...prod, WEBHOOK_ALLOWED_HOSTS: "localhost" })).toBeNull();
    expect(await mailHostError("127.0.0.1", { NODE_ENV: "development" })).toBeNull();
  });
});
