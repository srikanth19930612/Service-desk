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
      expect.stringMatching(/^SETTINGS_SECRET_KEY is not set/),
    ]);
  });

  it("refuses plain http in production, except on this machine, and warns about mismatched zones", () => {
    const r = checkEnvironment({ ...good, APP_URL: "http://desk.example.com", APP_TIME_ZONE: "Europe/London" });
    expect(r.errors).toEqual([expect.stringMatching(/^APP_URL must start with https:\/\/ in production/)]);
    expect(r.warnings.join(" ")).toMatch(/differ/);
    for (const local of ["http://localhost:3000", "http://127.0.0.1", "http://servicedesk.localhost"]) {
      expect(checkEnvironment({ ...good, APP_URL: local }).errors).toEqual([]);
    }
    // Not "localhost" written somewhere in a public name.
    expect(checkEnvironment({ ...good, APP_URL: "http://localhost.example.com" }).errors).toHaveLength(1);
  });

  it("needs the settings key in production, and only suggests it elsewhere", () => {
    const noKey: Record<string, string | undefined> = { ...good, SETTINGS_SECRET_KEY: undefined };
    expect(checkEnvironment(noKey).errors).toEqual([expect.stringMatching(/^SETTINGS_SECRET_KEY is not set/)]);
    const dev = checkEnvironment({ ...noKey, NODE_ENV: "development" });
    expect(dev.errors).toEqual([]);
    expect(dev.warnings.join(" ")).toMatch(/SETTINGS_SECRET_KEY is not set/);
    // A key of the wrong length is a mistake everywhere.
    expect(checkEnvironment({ ...good, NODE_ENV: "development", SETTINGS_SECRET_KEY: "c2hvcnQ=" }).errors).toHaveLength(1);
  });

  it("lets the password vault stay off, but stops on a vault key that is malformed or is the settings key again", () => {
    const other = Buffer.alloc(32, 3).toString("base64");
    expect(checkEnvironment({ ...good, VAULT_KEY: other })).toEqual({ errors: [], warnings: [] });
    expect(checkEnvironment({ ...good, VAULT_KEY: "c2hvcnQ=" }).errors).toEqual([expect.stringMatching(/VAULT_KEY/)]);
    expect(checkEnvironment({ ...good, VAULT_KEY: good.SETTINGS_SECRET_KEY }).errors).toEqual([expect.stringMatching(/VAULT_KEY/)]);
    // Phase 431: the key before a change of key stands only beside a different key in use.
    const older = Buffer.alloc(32, 9).toString("base64");
    expect(checkEnvironment({ ...good, VAULT_KEY: other, VAULT_KEY_PREVIOUS: older })).toEqual({ errors: [], warnings: [] });
    expect(checkEnvironment({ ...good, VAULT_KEY: other, VAULT_KEY_PREVIOUS: other }).errors).toEqual([expect.stringMatching(/same as VAULT_KEY/)]);
    expect(checkEnvironment({ ...good, VAULT_KEY_PREVIOUS: older }).errors).toEqual([expect.stringMatching(/VAULT_KEY is not/)]);
    expect(checkEnvironment({ ...good, VAULT_KEY: other, VAULT_KEY_PREVIOUS: "c2hvcnQ=" }).errors).toEqual([expect.stringMatching(/VAULT_KEY_PREVIOUS/)]);
  });

  it("reminds production to drop the first administrator's password, and says where unsent mail goes", () => {
    expect(checkEnvironment({ ...good, SEED_ADMIN_PASSWORD: "x" }).warnings).toEqual([expect.stringMatching(/^SEED_ADMIN_PASSWORD is still set/)]);
    const noSmtp: Record<string, string | undefined> = { ...good, SMTP_HOST: undefined, SMTP_FROM: undefined };
    expect(checkEnvironment(noSmtp).warnings.join(" ")).toMatch(/wait in the queue unsent/);
    expect(checkEnvironment({ ...noSmtp, NODE_ENV: "development" }).warnings.join(" ")).toMatch(/logged, not sent/);
  });

  it("only warns about APP_URL outside production", () => {
    expect(checkEnvironment({ DATABASE_URL: "x", TZ: "UTC", SMTP_HOST: "s", SMTP_FROM: "f" }).errors).toEqual([]);
  });

  it("throws with every error listed", () => {
    expect(() => assertEnvironment("test", { NODE_ENV: "production", TZ: "UTC" })).toThrow(/DATABASE_URL[\s\S]*APP_URL/);
  });
});
