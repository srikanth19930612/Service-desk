// Phase 422: the vault's own seal. Passwords kept for customers' systems are sealed with
// AES-256-GCM under VAULT_KEY: a key of its own, never the one that seals the desk's settings
// (SETTINGS_SECRET_KEY), so a leak of one does not open the other. Each sealed value is bound to
// its place (which login, which version): a value copied onto another row does not open.
// Without the key the vault is off; with a lost key the kept passwords are gone for good.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";

const PREFIX = "vk1:";
export class VaultKeyError extends Error {}

function rawKey(raw: string | undefined, name: string): Buffer | null {
  const v = raw?.trim();
  if (!v) return null;
  const key = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64");
  if (key.length !== 32) throw new VaultKeyError(`${name} must be 32 bytes, written as base64 or 64 hex characters.`);
  return key;
}

/** The vault key as set, or null when none is; a key that is not 32 bytes, or is the settings key, is an error. */
export function vaultKey(raw = process.env.VAULT_KEY, settingsRaw = process.env.SETTINGS_SECRET_KEY): Buffer | null {
  const key = rawKey(raw, "VAULT_KEY");
  if (!key) return null;
  let settings: Buffer | null = null;
  try {
    settings = rawKey(settingsRaw, "SETTINGS_SECRET_KEY");
  } catch {
    // The settings key has its own check; a broken one cannot equal this one.
  }
  if (settings && settings.equals(key)) throw new VaultKeyError("VAULT_KEY must not be the same as SETTINGS_SECRET_KEY. Generate a key of its own for the vault.");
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
function sealingKey(raw: string | undefined): Buffer {
  const key = vaultKey(raw);
  if (!key) throw new VaultKeyError("The password vault has no key. Set VAULT_KEY in the server configuration.");
  return Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "servicedesk-vault-v1", 32));
}

/** A short name of the key in use (never the key): tells two keys apart in a message. */
export function vaultKeyId(raw = process.env.VAULT_KEY): string | null {
  const key = vaultKey(raw);
  return key ? createHash("sha256").update("servicedesk-vault-key-id").update(key).digest("hex").slice(0, 8) : null;
}

/** Where a sealed value belongs: it opens only there. */
export const passwordPlace = (credentialId: string, version: number) => `credential:${credentialId}:password:${version}`;
export const notesPlace = (credentialId: string) => `credential:${credentialId}:notes`;

export function sealVault(plain: string, place: string, raw = process.env.VAULT_KEY): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", sealingKey(raw), iv);
  cipher.setAAD(Buffer.from(place, "utf8"));
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

/** The value, or throws when there is no key, it is another key, or the value was moved from its place. */
export function openVault(sealed: string, place: string, raw = process.env.VAULT_KEY): string {
  const key = sealingKey(raw);
  if (!sealed.startsWith(PREFIX)) throw new VaultKeyError("This kept password cannot be read.");
  const data = Buffer.from(sealed.slice(PREFIX.length), "base64");
  if (data.length < 28) throw new VaultKeyError("This kept password cannot be read.");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    decipher.setAAD(Buffer.from(place, "utf8"));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new VaultKeyError("This kept password was sealed with another key, or does not belong here.");
  }
}