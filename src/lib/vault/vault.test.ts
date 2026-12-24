import { randomBytes, webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { notesPlace, openVault, passwordPlace, previousVaultKey, previousVaultKeyId, sealedKeyId, sealedPrefix, sealVault, VaultKeyError, vaultKey, vaultKeyId, vaultReady } from "./box";
import { changeAllowed, stateLines } from "./cli";
import { keyStateOf, previousKeyFree, resealNeeded, sealFailed } from "./key-state";
import { generatePassword, GENERATOR_MAX, GENERATOR_MIN } from "./generator";
import { kindFromText, kindLabel } from "./kinds";

const KEY = randomBytes(32).toString("base64");
const OTHER = randomBytes(32).toString("hex");
const random = (v: Uint32Array) => webcrypto.getRandomValues(v);

describe("the vault's seal", () => {
  it("opens what it sealed, in its own place only", () => {
    const place = passwordPlace("cred1", 3);
    const sealed = sealVault("S3cret! päss 密码", place, KEY);
    // What is sealed names its key by a short hash, never the key.
    expect(sealed.startsWith(`vk2:${vaultKeyId(KEY)}:`)).toBe(true);
    expect(sealedKeyId(sealed)).toBe(vaultKeyId(KEY));
    expect(sealed).not.toContain("S3cret");
    expect(openVault(sealed, place, KEY)).toBe("S3cret! päss 密码");
    // The same password sealed twice never reads the same.
    expect(sealVault("S3cret! päss 密码", place, KEY)).not.toBe(sealed);
    // Another version, another login, the notes' place, another key: none opens it.
    for (const wrong of [passwordPlace("cred1", 2), passwordPlace("cred2", 3), notesPlace("cred1")]) expect(() => openVault(sealed, wrong, KEY)).toThrow(VaultKeyError);
    expect(() => openVault(sealed, place, OTHER)).toThrow(VaultKeyError);
    // A changed byte is noticed.
    const start = sealedPrefix(vaultKeyId(KEY)!);
    const bytes = Buffer.from(sealed.slice(start.length), "base64");
    bytes[bytes.length - 1] ^= 1;
    expect(() => openVault(`${start}${bytes.toString("base64")}`, place, KEY)).toThrow(VaultKeyError);
    expect(() => openVault("v1:abc", place, KEY)).toThrow(VaultKeyError);
    expect(() => openVault("vk1:AAAA", place, KEY)).toThrow(VaultKeyError);
    expect(() => openVault(`${start}AAAA`, place, KEY)).toThrow(VaultKeyError);
    // The name of another key on it does not make this key open it, nor the other way round.
    expect(() => openVault(sealed.replace(start, sealedPrefix(vaultKeyId(OTHER)!)), place, KEY)).toThrow(VaultKeyError);
  });

  it("opens what the previous key sealed while a change of key is under way, and seals only with the new one", () => {
    const place = passwordPlace("cred1", 1);
    const old = sealVault("before the change", place, OTHER);
    // The new key alone cannot open it; beside the previous key it can.
    expect(() => openVault(old, place, KEY)).toThrow(VaultKeyError);
    expect(openVault(old, place, { current: KEY, previous: OTHER })).toBe("before the change");
    // Everything new is sealed with the key in use, and needs no previous key.
    const fresh = sealVault("before the change", place, { current: KEY, previous: OTHER });
    expect(sealedKeyId(fresh)).toBe(vaultKeyId(KEY));
    expect(openVault(fresh, place, KEY)).toBe("before the change");
    expect(() => openVault(fresh, place, OTHER)).toThrow(VaultKeyError);
    // A key named alone never picks up a previous key from the environment.
    const had = process.env.VAULT_KEY_PREVIOUS;
    process.env.VAULT_KEY_PREVIOUS = OTHER;
    try {
      expect(() => openVault(old, place, KEY)).toThrow(VaultKeyError);
    } finally {
      if (had === undefined) delete process.env.VAULT_KEY_PREVIOUS;
      else process.env.VAULT_KEY_PREVIOUS = had;
    }
  });

  it("still opens a value kept before values named their key, with either key held", () => {
    // The Phase 422 format, made by hand: "vk1:" and no key id.
    const place = notesPlace("cred9");
    const named = sealVault("an older note", place, OTHER);
    const older = `vk1:${named.slice(sealedPrefix(vaultKeyId(OTHER)!).length)}`;
    expect(sealedKeyId(older)).toBe("");
    expect(openVault(older, place, OTHER)).toBe("an older note");
    expect(openVault(older, place, { current: KEY, previous: OTHER })).toBe("an older note");
    expect(() => openVault(older, place, KEY)).toThrow(VaultKeyError);
    expect(sealedKeyId("plain text")).toBeNull();
  });

  it("takes a previous key only beside a key in use, and only a different one", () => {
    expect(previousVaultKey("", KEY)).toBeNull();
    expect(previousVaultKey(OTHER, KEY, "")).toHaveLength(32);
    expect(previousVaultKeyId(OTHER, KEY)).toBe(vaultKeyId(OTHER));
    expect(() => previousVaultKey(OTHER, "", "")).toThrow(/VAULT_KEY is not/);
    expect(() => previousVaultKey(KEY, KEY, "")).toThrow(/same as VAULT_KEY/);
    expect(() => previousVaultKey(Buffer.from(KEY, "base64").toString("hex"), KEY, "")).toThrow(/same as VAULT_KEY/);
    expect(() => previousVaultKey(OTHER, KEY, OTHER)).toThrow(/SETTINGS_SECRET_KEY/);
    expect(() => previousVaultKey("too-short", KEY, "")).toThrow(/VAULT_KEY_PREVIOUS must be 32 bytes/);
  });

  it("counts what each key sealed, and what no held key can open", () => {
    const counts = [
      { key: "aaaaaaaa", n: 5 },
      { key: "bbbbbbbb", n: 3 },
      { key: "", n: 2 },
      { key: "cccccccc", n: 1 },
      { key: "?", n: 1 },
    ];
    const during = keyStateOf(counts, "aaaaaaaa", "bbbbbbbb");
    expect(during).toEqual({ keyId: "aaaaaaaa", previousId: "bbbbbbbb", total: 12, current: 5, previous: 3, older: 2, unreadable: 2, missingKeys: ["?", "cccccccc"], lastSeal: null });
    expect(resealNeeded(during)).toBe(true);
    // Without the previous key held, what it sealed cannot be opened here.
    expect(keyStateOf(counts, "aaaaaaaa", null)).toMatchObject({ previous: 0, unreadable: 5, missingKeys: ["?", "bbbbbbbb", "cccccccc"] });
    expect(resealNeeded(keyStateOf([{ key: "aaaaaaaa", n: 4 }], "aaaaaaaa", "bbbbbbbb"))).toBe(false);
  });

  it("lets the previous key go only when nothing can still need it, and a change start only on a sound vault", () => {
    const at = new Date("2027-01-10T12:00:00Z");
    const settled = keyStateOf([{ key: "aaaaaaaa", n: 4 }], "aaaaaaaa", "bbbbbbbb");
    expect(previousKeyFree(settled)).toEqual({ free: true });
    expect(previousKeyFree(keyStateOf([{ key: "aaaaaaaa", n: 4 }, { key: "bbbbbbbb", n: 1 }], "aaaaaaaa", "bbbbbbbb"))).toMatchObject({ free: false, why: expect.stringContaining("1 kept value still needs sealing again") });
    // A value that names no key may be the previous key's.
    expect(previousKeyFree(keyStateOf([{ key: "", n: 2 }], "aaaaaaaa", "bbbbbbbb"))).toMatchObject({ free: false });
    expect(previousKeyFree(keyStateOf([], "aaaaaaaa", null))).toMatchObject({ free: false, why: expect.stringContaining("No previous key") });

    expect(changeAllowed(keyStateOf([{ key: "aaaaaaaa", n: 4 }, { key: "", n: 1 }], "aaaaaaaa", null))).toEqual({ ok: true });
    expect(changeAllowed(settled)).toMatchObject({ ok: false, why: expect.stringContaining("already under way") });
    expect(changeAllowed(keyStateOf([{ key: "cccccccc", n: 1 }], "aaaaaaaa", null))).toMatchObject({ ok: false, why: expect.stringContaining("does not hold") });

    // A sealing that left values unopened counts only while something is still to seal.
    expect(sealFailed(keyStateOf([{ key: "", n: 2 }], "aaaaaaaa", null, { at, unreadable: 2 }))).toBe(2);
    expect(sealFailed(keyStateOf([{ key: "aaaaaaaa", n: 2 }], "aaaaaaaa", null, { at, unreadable: 2 }))).toBe(0);
    expect(sealFailed(keyStateOf([{ key: "", n: 2 }], "aaaaaaaa", null))).toBe(0);

    // What the server's script reads: short names and counts on the first line, never a key.
    const lines = stateLines(keyStateOf([{ key: "aaaaaaaa", n: 4 }, { key: "bbbbbbbb", n: 1 }, { key: "cccccccc", n: 2 }], "aaaaaaaa", "bbbbbbbb"));
    expect(lines[0]).toBe("key=aaaaaaaa previous=bbbbbbbb total=7 current=4 previous_sealed=1 older=0 unreadable=2");
    expect(lines.join(" ")).toContain("(cccccccc)");
    expect(stateLines(keyStateOf([], "aaaaaaaa", null))[0]).toContain("previous=none ");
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