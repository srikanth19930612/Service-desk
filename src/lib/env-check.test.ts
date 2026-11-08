import { describe, expect, it } from "vitest";
import { assertEnvironment, checkEnvironment } from "./env-check";

const good = { NODE_ENV: "production", DATABASE_URL: "postgresql://x", APP_URL: "https://desk.example.com", TZ: "Asia/Kolkata", SMTP_HOST: "smtp.example.com", SMTP_FROM: "Desk <d@example.com>", SETTINGS_SECRET_KEY: Buffer.alloc(32, 1).toString("base64") };

describe("checkEnvironment", () => {
  it("accepts a complete production setup", () => {
    expect(checkEnvironment(good)).toEqual({ errors: [], warnings: [] });
  });

  it("reports missing and malformed settings", () => {
    const r = checkEnvironment({ NODE_ENV: "production", APP_URL: "desk", TZ: "Mars/Olympus", TRUSTED_PROXY_COUNT: "one", IMAP_HOST: "imap.example.com" });
    expect(r.errors).toEqual([
      "DATABASE_URL is not set.",
      'APP_URL is not a valid URL: "desk".',
      'TZ is not a known time zone: "Mars/Olympus". Use a name such as Asia/Kolkata.',
      "TRUSTED_PROXY_COUNT must be a whole number (the reverse proxies in front of the app, usually 1).",
      "IMAP_HOST is set but IMAP_USER or IMAP_PASSWORD is missing.",
    ]);
  });

  it("warns about plain http and mismatched zones", () => {
    const r = checkEnvironment({ ...good, APP_URL: "http://desk.example.com", APP_TIME_ZONE: "Europe/London" });
    expect(r.errors).toEqual([]);
    expect(r.warnings.join(" ")).toMatch(/not https/);
    expect(r.warnings.join(" ")).toMatch(/differ/);
  });

  it("only warns about APP_URL outside production", () => {
    expect(checkEnvironment({ DATABASE_URL: "x", TZ: "UTC", SMTP_HOST: "s", SMTP_FROM: "f" }).errors).toEqual([]);
  });

  it("throws with every error listed", () => {
    expect(() => assertEnvironment("test", { NODE_ENV: "production", TZ: "UTC" })).toThrow(/DATABASE_URL[\s\S]*APP_URL/);
  });
});
