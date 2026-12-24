// Phase 426: the keys other systems sign in with (Setup > API keys). A key is shown once, when it
// is made; the desk keeps only its SHA-256 hash and its first characters. Pure but for randomBytes.
import { randomBytes } from "node:crypto";
import { hashToken } from "@/lib/auth/session-token";

/** What a key may do. A key holds one or more; the person it acts as limits it further. */
export const API_SCOPES = {
  "requests.read": "Read requests",
  "requests.write": "Create requests and add notes",
  alarms: "Report alarms that open requests",
} as const;
export type ApiScope = keyof typeof API_SCOPES;
export const isScope = (value: string): value is ApiScope => Object.hasOwn(API_SCOPES, value);

/** How long a new key lasts, in days ("never" has no end). */
export const KEY_LIFE = { "30": "30 days", "90": "90 days", "365": "1 year", never: "No end date" } as const;
export type KeyLife = keyof typeof KEY_LIFE;
export const isKeyLife = (value: string): value is KeyLife => Object.hasOwn(KEY_LIFE, value);

/** The end of a key made now, or null for one with no end. */
export function keyEnd(life: KeyLife, now = new Date()): Date | null {
  return life === "never" ? null : new Date(now.getTime() + Number(life) * 86_400_000);
}

// No look-alikes (0 O, 1 l I): a key is sometimes read aloud or typed.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
const ID_LENGTH = 8;
const SECRET_LENGTH = 40;
export const KEY_PATTERN = /^sdk_[A-Za-z0-9]{8}_[A-Za-z0-9]{40}$/;

/** Random characters of the alphabet, each as likely as the next (bytes past a whole multiple are thrown away). */
function randomText(length: number): string {
  const fair = 256 - (256 % ALPHABET.length);
  let out = "";
  while (out.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < fair && out.length < length) out += ALPHABET[byte % ALPHABET.length];
    }
  }
  return out;
}

/** A new key (about 230 bits of it are secret), the start of it that is shown, and the hash that is kept. */
export function newKey(): { key: string; prefix: string; hash: string } {
  const prefix = `sdk_${randomText(ID_LENGTH)}`;
  const key = `${prefix}_${randomText(SECRET_LENGTH)}`;
  return { key, prefix, hash: hashToken(key) };
}

/** The key in an Authorization header ("Bearer sdk_..."), or null when there is none of the right shape. */
export function bearerKey(header: string | null | undefined): string | null {
  const match = /^Bearer[ \t]+(\S+)$/i.exec((header ?? "").trim());
  return match && KEY_PATTERN.test(match[1]) ? match[1] : null;
}

export type KeyState = "active" | "revoked" | "expired";

export function keyState(key: { revokedAt: Date | null; expiresAt: Date | null }, now = new Date()): KeyState {
  if (key.revokedAt) return "revoked";
  return key.expiresAt && key.expiresAt.getTime() <= now.getTime() ? "expired" : "active";
}
