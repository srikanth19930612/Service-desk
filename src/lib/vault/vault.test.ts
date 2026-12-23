import { randomBytes, webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { notesPlace, openVault, passwordPlace, sealVault, VaultKeyError, vaultKey, vaultKeyId, vaultReady } from "./box";
import { generatePassword, GENERATOR_MAX, GENERATOR_MIN } from "./generator";
import { kindFromText, kindLabel } from "./kinds";

const KEY = randomBytes(32).toString("base64");
const OTHER = randomBytes(32).toString("hex");
const random = (v: Uint32Array) => webcrypto.getRandomValues(v);

describe("the vault's seal", () => {
  it("opens what it sealed, in its own place only", () => {
    const place = passwordPlace("cred1", 3);
    const sealed = sealVault("S3cret! päss 密码", place, KEY);
    expect(sealed.startsWith("vk1:")).toBe(true);
    expect(sealed).not.toContain("S3cret");
    expect(openVault(sealed, place, KEY)).toBe("S3cret! päss 密码");
    // The same password sealed twice never reads the same.
    expect(sealVault("S3cret! päss 密码", place, KEY)).not.toBe(sealed);
    // Another version, another login, the notes' place, another key: none opens it.
    for (const wrong of [passwordPlace("cred1", 2), passwordPlace("cred2", 3), notesPlace("cred1")]) expect(() => openVault(sealed, wrong, KEY)).toThrow(VaultKeyError);
    expect(() => openVault(sealed, place, OTHER)).toThrow(VaultKeyError);
    // A changed byte is noticed.
    const bytes = Buffer.from(sealed.slice(4), "base64");
    bytes[bytes.length - 1] ^= 1;
    expect(() => openVault(`vk1:${bytes.toString("base64")}`, place, KEY)).toThrow(VaultKeyError);
    expect(() => openVault("v1:abc", place, KEY)).toThrow(VaultKeyError);
    expect(() => openVault("vk1:AAAA", place, KEY)).toThrow(VaultKeyError);
  });

  it("needs a key of its own", () => {
    expect(vaultReady(undefined)).toBe(false);
    expect(vaultReady("", KEY)).toBe(false);
    expect(vaultReady(KEY, OTHER)).toBe(true);
    expect(vaultReady("too-short", OTHER)).toBe(false);
    // The settings key cannot double as the vault key, in either spelling.
    expect(vaultReady(KEY, KEY)).toBe(false);
    expect(vaultReady(Buffer.from(KEY, "base64").toString("hex"), KEY)).toBe(false);
    expect(() => vaultKey(KEY, KEY)).toThrow(/must not be the same/);
    expect(() => sealVault("x", "p", undefined)).toThrow(/has no key/);
    expect(vaultKeyId(KEY)).toMatch(/^[0-9a-f]{8}$/);
    expect(vaultKeyId(KEY)).not.toBe(vaultKeyId(OTHER));
    expect(vaultKeyId(undefined)).toBeNull();
  });
});

describe("the password generator", () => {
  it("keeps to the length and has one of each chosen set", () => {
    for (let i = 0; i < 50; i++) {
      const p = generatePassword({ length: 20 }, random);
      expect(p).toHaveLength(20);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).toMatch(/[!@#$%^&*\-_=+?]/);
      expect(p).not.toMatch(/[O0oIl1|]/);
    }
    expect(generatePassword({ length: 3 }, random)).toHaveLength(GENERATOR_MIN);
    expect(generatePassword({ length: 900 }, random)).toHaveLength(GENERATOR_MAX);
    expect(generatePassword({ length: 12, upper: false, symbols: false, avoidLookAlikes: false }, random)).toMatch(/^[a-z0-9]{12}$/);
    // Nothing ticked still gives a password.
    expect(generatePassword({ length: 10, upper: false, lower: false, digits: false, symbols: false }, random)).toMatch(/^[a-z2-9]{10}$/);
    expect(new Set(Array.from({ length: 20 }, () => generatePassword({}, random))).size).toBe(20);
  });
});

describe("the kind of a login", () => {
  it("is read from what a file says", () => {
    expect(kindFromText("Firewall")).toBe("firewall");
    expect(kindFromText(" nvr ")).toBe("camera");
    expect(kindFromText("Wi-Fi")).toBe("wifi");
    expect(kindFromText("Cloud or web account")).toBe("cloud");
    expect(kindFromText("toaster")).toBeNull();
    expect(kindFromText("")).toBeNull();
    expect(kindLabel("server")).toBe("Server");
    expect(kindLabel("gone")).toBe("Other");
  });
});