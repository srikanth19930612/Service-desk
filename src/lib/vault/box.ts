// Phase 422: the vault's own seal. Passwords kept for customers' systems are sealed with
// AES-256-GCM under VAULT_KEY: a key of its own, never the one that seals the desk's settings
// (SETTINGS_SECRET_KEY), so a leak of one does not open the other. Each sealed value is bound to
// its place (which login, which version): a value copied onto another row does not open.
// Without the key the vault is off; with a lost key the kept passwords are gone for good.
//
// Phase 431: the key can be changed. A sealed value now names the key that sealed it
// ("vk2:<key id>:..."; the id is a short hash, never the key), and while a change is under way
// the server holds two keys: VAULT_KEY seals everything new, VAULT_KEY_PREVIOUS still opens what
// the old key sealed until it has all been sealed again (service.ts, resealVault). Values written
// before this phase ("vk1:...") name no key: they are tried with both.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

const PREFIX_OLD = "vk1:";
const PREFIX = "vk2:";
export class VaultKeyError extends Error {}

function rawKey(raw: string | undefined, name: string): Buffer | null {
  const v = raw?.trim();
  if (!v) return null;
  const key = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64");
  if (key.length !== 32) throw new VaultKeyError(`${name} must be 32 bytes, written as base64 or 64 hex characters.`);
  return key;
}

function settingsKey(settingsRaw: string | undefined): Buffer | null {
  try {
    return rawKey(settingsRaw, "SETTINGS_SECRET_KEY");
  } catch {
    // The settings key has its own check; a broken one cannot equal a vault key.
    return null;
  }
}

/** The vault key as set, or null when none is; a key that is not 32 bytes, or is the settings key, is an error. */
export function vaultKey(raw = process.env.VAULT_KEY, settingsRaw = process.env.SETTINGS_SECRET_KEY): Buffer | null {
  const key = rawKey(raw, "VAULT_KEY");
  if (!key) return null;
  if (settingsKey(settingsRaw)?.equals(key)) throw new VaultKeyError("VAULT_KEY must not be the same as SETTINGS_SECRET_KEY. Generate a key of its own for the vault.");
  return key;
}

/**
 * The key the vault had before a change of key (VAULT_KEY_PREVIOUS), or null when none is set. It only opens; nothing
 * is sealed with it. It is an error for it to be malformed, to stand without VAULT_KEY, or to equal either other key.
 */
export function previousVaultKey(raw = process.env.VAULT_KEY_PREVIOUS, currentRaw = process.env.VAULT_KEY, settingsRaw = process.env.SETTINGS_SECRET_KEY): Buffer | null {
  const key = rawKey(raw, "VAULT_KEY_PREVIOUS");
  if (!key) return null;
  const current = vaultKey(currentRaw, settingsRaw);
  if (!current) throw new VaultKeyError("VAULT_KEY_PREVIOUS is set but VAULT_KEY is not. The new key goes in VAULT_KEY; the key it replaces goes in VAULT_KEY_PREVIOUS.");
  if (current.equals(key)) throw new VaultKeyError("VAULT_KEY_PREVIOUS is the same as VAULT_KEY. Put the new key in VAULT_KEY, or remove VAULT_KEY_PREVIOUS.");
  if (settingsKey(settingsRaw)?.equals(key)) throw new VaultKeyError("VAULT_KEY_PREVIOUS must not be the same as SETTINGS_SECRET_KEY.");
  return key;
}

/** Whether passwords can be kept: a valid vault key is set. */
export function vaultReady(raw = process.env.VAULT_KEY, settingsRaw = process.env.SETTINGS_SECRET_KEY): boolean {
  try {
    return vaultKey(raw, settingsRaw) !== null;
  } catch {
    return false;
  }
}

/** The key values are sealed with: derived from the vault key, so the key itself never seals anything. */
const derived = (key: Buffer) => Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "servicedesk-vault-v1", 32));

const idOf = (key: Buffer) => createHash("sha256").update("servicedesk-vault-key-id").update(key).digest("hex").slice(0, 8);

/** A short name of the key in use (never the key): tells two keys apart in a message, and is written into what the key seals. */
export function vaultKeyId(raw = process.env.VAULT_KEY): string | null {
  const key = vaultKey(raw);
  return key ? idOf(key) : null;
}

/** The short name of the previous key, or null when none is set. */
export function previousVaultKeyId(raw = process.env.VAULT_KEY_PREVIOUS, currentRaw = process.env.VAULT_KEY): string | null {
  const key = previousVaultKey(raw, currentRaw);
  return key ? idOf(key) : null;
}

/**
 * The keys a call works with. Given as one string it is the vault key alone, with NO previous key: a caller that names
 * its key never picks one up from the environment by accident.
 */
export type VaultKeys = string | { current: string | undefined; previous?: string | undefined };

const envKeys = (): VaultKeys => ({ current: process.env.VAULT_KEY, previous: process.env.VAULT_KEY_PREVIOUS });

function keysOf(keys: VaultKeys): { current: Buffer; previous: Buffer | null } {
  const named = typeof keys === "string" ? { current: keys, previous: undefined } : keys;
  // "?? """: a key given as undefined is no key. Left undefined it would be read from the environment after all.
  const current = vaultKey(named.current ?? "");
  if (!current) throw new VaultKeyError("The password vault has no key. Set VAULT_KEY in the server configuration.");
  // An empty previous key is none; a set one is checked against the current key it is used beside.
  return { current, previous: named.previous?.trim() ? previousVaultKey(named.previous, named.current ?? "") : null };
}

/** Where a sealed value belongs: it opens only there. */
export const passwordPlace = (credentialId: string, version: number) => `credential:${credentialId}:password:${version}`;
export const notesPlace = (credentialId: string) => `credential:${credentialId}:notes`;

/** Which key sealed a value: its id, "" for a value from before keys were named (vk1), null when it is not a sealed value. */
export function sealedKeyId(sealed: string): string | null {
  if (sealed.startsWith(PREFIX_OLD)) return "";
  const match = /^vk2:([0-9a-f]{8}):/.exec(sealed);
  return match ? match[1] : null;
}

/** The start every value sealed by this key has: what a count of "sealed with this key" looks for. */
export const sealedPrefix = (keyId: string) => `${PREFIX}${keyId}:`;
export const OLD_SEALED_PREFIX = PREFIX_OLD;

/** Seals with the vault key (never the previous one). */
export function sealVault(plain: string, place: string, keys: VaultKeys = envKeys()): string {
  const { current } = keysOf(keys);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derived(current), iv);
  cipher.setAAD(Buffer.from(place, "utf8"));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return sealedPrefix(idOf(current)) + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

function openWith(key: Buffer, data: Buffer, place: string): string | null {
  try {
    const decipher = createDecipheriv("aes-256-gcm", derived(key), data.subarray(0, 12));
    decipher.setAAD(Buffer.from(place, "utf8"));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * The value, or throws when there is no key, it was sealed with a key this server does not hold, or the value was
 * moved from its place. A value that names its key is opened with that key only; an older one is tried with each.
 */
export function openVault(sealed: string, place: string, keys: VaultKeys = envKeys()): string {
  const { current, previous } = keysOf(keys);
  const held = previous ? [current, previous] : [current];
  const keyId = sealedKeyId(sealed);
  if (keyId === null) throw new VaultKeyError("This kept password cannot be read.");
  const body = keyId === "" ? sealed.slice(PREFIX_OLD.length) : sealed.slice(sealedPrefix(keyId).length);
  const data = Buffer.from(body, "base64");
  if (data.length < 28) throw new VaultKeyError("This kept password cannot be read.");
  for (const key of keyId === "" ? held : held.filter((k) => idOf(k) === keyId)) {
    const plain = openWith(key, data, place);
    if (plain !== null) return plain;
  }
  throw new VaultKeyError("This kept password was sealed with another key, or does not belong here.");
}
