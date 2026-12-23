import { describe, expect, it } from "vitest";
import { checkEnvironment } from "@/lib/env-check";
import { envIncoming, envOutgoing, imapOptions, mailSecurityError, smtpOptions } from "@/lib/mail/config";
import { canSealSecrets, openSecret, sealSecret, SecretKeyError, secretKey } from "@/lib/secret-box";

const KEY = Buffer.alloc(32, 7).toString("base64");
const OTHER = Buffer.alloc(32, 9).toString("hex");

describe("sealed secrets", () => {
  it("open with the key that sealed them, and differ each time", () => {
    const a = sealSecret("p@ss wörd", KEY);
    const b = sealSecret("p@ss wörd", KEY);
    expect(a).not.toBe(b);
    expect(a.startsWith("v1:")).toBe(true);
    expect(a).not.toContain("p@ss");
    expect(openSecret(a, KEY)).toBe("p@ss wörd");
  });

  it("refuse another key, a tampered value, or no key", () => {
    const sealed = sealSecret("secret", KEY);
    expect(() => openSecret(sealed, OTHER)).toThrow(SecretKeyError);
    expect(() => openSecret(sealed.slice(0, -4) + "AAAA", KEY)).toThrow("sealed with another key");
    expect(() => openSecret("plain", KEY)).toThrow("not readable");
    expect(() => openSecret(sealed, "")).toThrow("SETTINGS_SECRET_KEY is not set");
    expect(() => sealSecret("x", undefined)).toThrow(SecretKeyError);
  });

  it("take a key of 32 bytes as base64 or hex only", () => {
    expect(secretKey(OTHER)?.length).toBe(32);
    expect(secretKey("  ")).toBeNull();
    expect(() => secretKey("c2hvcnQ=")).toThrow("32 bytes");
    expect([canSealSecrets(KEY), canSealSecrets(""), canSealSecrets("c2hvcnQ=")]).toEqual([true, false, false]);
  });

  it("are checked when the servers start: a wrong key stops them, a missing one is a warning", () => {
    const base = { DATABASE_URL: "postgres://x", APP_TIME_ZONE: "Asia/Kolkata", TZ: "Asia/Kolkata" };
    expect(checkEnvironment({ ...base, SETTINGS_SECRET_KEY: KEY }).warnings.join(" ")).not.toContain("SETTINGS_SECRET_KEY");
    expect(checkEnvironment(base).warnings.join(" ")).toContain("SETTINGS_SECRET_KEY is not set");
    expect(checkEnvironment({ ...base, SETTINGS_SECRET_KEY: "short" }).errors.join(" ")).toContain("32 bytes");
  });
});

describe("the server configuration's servers", () => {
  it("are read from SMTP_* and IMAP_* as before", () => {
    expect(envOutgoing({})).toBeNull();
    expect(envOutgoing({ SMTP_HOST: "smtp.x", SMTP_FROM: "Desk <Desk@X.test>" })).toMatchObject({ source: "env", port: 587, security: "auto", user: null, password: null, address: "desk@x.test" });
    expect(envIncoming({ IMAP_HOST: "imap.x" })).toBeNull();
    expect(envIncoming({ IMAP_HOST: "imap.x", IMAP_USER: "u", IMAP_PASSWORD: "p", IMAP_SECURE: "false" })).toMatchObject({ port: 993, security: "auto", mailbox: "INBOX" });
    expect(envIncoming({ IMAP_HOST: "imap.x", IMAP_USER: "u" })?.security).toBe("ssl");
  });
});

describe("connection options", () => {
  const smtp = (security: "none" | "starttls" | "ssl" | "auto", port = 587) => smtpOptions({ host: "h", port, security, user: null, password: null });
  it("map each security choice exactly, with timeouts", () => {
    expect(smtp("ssl")).toMatchObject({ secure: true });
    expect(smtp("starttls")).toMatchObject({ secure: false, requireTLS: true });
    expect(smtp("none")).toMatchObject({ secure: false, ignoreTLS: true });
    expect(smtp("auto", 465)).toMatchObject({ secure: true });
    expect(smtp("auto")).not.toHaveProperty("ignoreTLS");
    expect(smtp("none").auth).toBeUndefined();
    expect(smtp("none").connectionTimeout).toBeGreaterThan(0);
    expect(smtpOptions({ host: "h", port: 25, security: "none", user: "u", password: "p" }).auth).toEqual({ user: "u", pass: "p" });

    const imap = (security: "none" | "starttls" | "ssl") => imapOptions({ host: "h", port: 143, security, user: "u", password: "p" });
    expect(imap("ssl")).toMatchObject({ secure: true });
    expect(imap("starttls")).toMatchObject({ secure: false, doSTARTTLS: true });
    expect(imap("none")).toMatchObject({ secure: false, doSTARTTLS: false });
    expect(imap("none").greetingTimeout).toBeGreaterThan(0);
  });
});

describe("a mail server without protection (Phase 415)", () => {
  const production = { NODE_ENV: "production" };

  it("may not be signed in to in production", () => {
    expect(mailSecurityError("none", true, production)).toMatch(/clear text/);
  });

  it("may relay without a sign-in, and any protected connection is fine", () => {
    expect(mailSecurityError("none", false, production)).toBeNull();
    expect(mailSecurityError("starttls", true, production)).toBeNull();
    expect(mailSecurityError("ssl", true, production)).toBeNull();
  });

  it("is left alone outside production, for a local test server", () => {
    expect(mailSecurityError("none", true, { NODE_ENV: "development" })).toBeNull();
    expect(mailSecurityError("none", true, { NODE_ENV: "test" })).toBeNull();
  });
});
