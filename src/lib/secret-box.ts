// Seals secrets kept in the database (the mail servers' passwords) with AES-256-GCM, under a key
// that lives only in the server configuration (SETTINGS_SECRET_KEY: 32 bytes, base64 or hex).
// Without the key nothing can be sealed or opened; a changed key makes old values unreadable,
// and they are entered again.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const PREFIX = "v1:";
/** How every sealed value starts. */
export const SEALED_PREFIX = PREFIX;

export class SecretKeyError extends Error {}

/** The key, or null when none is set; a key that is set but not 32 bytes is an error. */
export function secretKey(raw = process.env.SETTINGS_SECRET_KEY): Buffer | null {
  const v = raw?.trim();
  if (!v) return null;
  const key = /^[0-9a-f]{64}$/i.test(v) ? Buffer.from(v, "hex") : Buffer.from(v, "base64");
  if (key.length !== 32) throw new SecretKeyError("SETTINGS_SECRET_KEY must be 32 bytes, written as base64 or 64 hex characters.");
  return key;
}

/** Whether secrets can be kept: a valid key is set. */
export function canSealSecrets(raw = process.env.SETTINGS_SECRET_KEY) {
  try {
    return secretKey(raw) !== null;
  } catch {
    return false;
  }
}

export function sealSecret(plain: string, raw = process.env.SETTINGS_SECRET_KEY): string {
  const key = secretKey(raw);
  if (!key) throw new SecretKeyError("Set SETTINGS_SECRET_KEY in the server configuration to keep passwords here.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64");
}

/** The secret, or throws when there is no key or it is not the one that sealed it. */
export function openSecret(sealed: string, raw = process.env.SETTINGS_SECRET_KEY): string {
  const key = secretKey(raw);
  if (!key) throw new SecretKeyError("SETTINGS_SECRET_KEY is not set, so the saved password cannot be read. Set it, or enter the password again.");
  if (!sealed.startsWith(PREFIX)) throw new SecretKeyError("The saved password is not readable. Enter it again.");
  const data = Buffer.from(sealed.slice(PREFIX.length), "base64");
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
    decipher.setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
  } catch {
    throw new SecretKeyError("The saved password was sealed with another key. Enter it again.");
  }
}
