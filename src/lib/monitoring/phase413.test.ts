// Phase 413: the System status row for backup encryption.
import { describe, expect, it } from "vitest";
import { backupEncryptionCheck } from "./checks";

describe("backup encryption on System status", () => {
  it("is off until a backup is recorded", () => {
    expect(backupEncryptionCheck({ production: true, newest: null })).toMatchObject({ key: "backupEncryption", state: "off" });
  });

  it("is fine when the newest backup is encrypted, and reminds of the passphrase", () => {
    const check = backupEncryptionCheck({ production: true, newest: { encrypted: true } });
    expect(check.state).toBe("ok");
    expect(check.detail).toContain("copy of its passphrase off the server");
  });

  it("shows a plain backup as a problem in production, without alarming anybody", () => {
    expect(backupEncryptionCheck({ production: true, newest: { encrypted: false } })).toMatchObject({ state: "problem", alert: "none" });
  });

  it("says nothing of it elsewhere", () => {
    expect(backupEncryptionCheck({ production: false, newest: { encrypted: false } }).state).toBe("off");
  });
});