// Phase 164: time-based one-time codes (RFC 6238) as authenticator apps make them: HMAC-SHA1,
// six digits, a new code every 30 seconds. Pure, so it is tested against the RFC's own vectors.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Codes one step either side still count, for a phone clock a little off. */
export const TOTP_WINDOW = 1;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(bytes: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Reads a base32 secret as people type it: any case, spaces and dashes ignored, no padding needed. */
export function base32Decode(text: string): Buffer {
  const clean = text.toUpperCase().replace(/[\s-]/g, "").replace(/=+$/, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("Not a base32 secret.");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** A new secret: 20 random bytes (160 bits, as RFC 4226 recommends), in base32. */
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function totpStep(at = Date.now()): number {
  return Math.floor(at / 1000 / TOTP_STEP_SECONDS);
}

/** The code for one step (HOTP of the step counter, RFC 4226). */
export function totpCode(secret: Buffer, step: number, digits = TOTP_DIGITS): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", secret).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return n.toString().padStart(digits, "0");
}

/** Takes what was typed ("123 456", "123-456") down to its digits; null when it is not a code. */
export function cleanCode(typed: string): string | null {
  const digits = typed.replace(/[\s-]/g, "");
  return new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(digits) ? digits : null;
}

/**
 * The step a typed code belongs to, within the window around now; null when it matches none.
 * Every step in the window is compared, so the time taken does not tell which one matched.
 */
export function matchTotp(secretBase32: string, typed: string, at = Date.now()): number | null {
  const code = cleanCode(typed);
  if (!code) return null;
  const secret = base32Decode(secretBase32);
  const now = totpStep(at);
  let found: number | null = null;
  for (let s = now - TOTP_WINDOW; s <= now + TOTP_WINDOW; s++) {
    if (timingSafeEqual(Buffer.from(totpCode(secret, s)), Buffer.from(code)) && found === null) found = s;
  }
  return found;
}

/** Characters of the desk's name kept as the issuer the app shows. */
export const ISSUER_MAX = 30;
/** Longest otpauth link drawn as a QR code: a 30-character issuer of 4-byte characters, encoded twice, plus a long address. */
export const OTPAUTH_QR_MAX = 1200;

/**
 * The link an authenticator app reads from the QR code. The label is "issuer:account", both
 * percent-encoded, and the issuer is repeated as a parameter as the apps expect.
 */
export function otpauthUri(secretBase32: string, account: string, fullIssuer: string): string {
  // The apps show only a short name, and a long one (percent-encoded twice) would not fit a QR code.
  const issuer = Array.from(fullIssuer.trim()).slice(0, ISSUER_MAX).join("");
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const q = new URLSearchParams({ secret: secretBase32, issuer, algorithm: "SHA1", digits: String(TOTP_DIGITS), period: String(TOTP_STEP_SECONDS) });
  return `otpauth://totp/${label}?${q.toString().replace(/\+/g, "%20")}`;
}

/** Shows a secret in groups of four, easier to type into an app by hand. */
export function groupSecret(secretBase32: string): string {
  return secretBase32.replace(/(.{4})/g, "$1 ").trim();
}

// ---------------------------------------------------------------------------------------------
// Recovery codes: ten one-time codes for a lost phone, each 10 characters of base32 (50 bits).
// Only their SHA-256 hashes are kept; with that much randomness a slow hash adds nothing.
// ---------------------------------------------------------------------------------------------

export const RECOVERY_CODE_COUNT = 10;

export function newRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const raw = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });
}

/** Typed recovery codes are compared without case, spaces or the dash. */
export function normaliseRecoveryCode(typed: string): string | null {
  const clean = typed.toLowerCase().replace(/[\s-]/g, "");
  return /^[a-z2-7]{10}$/.test(clean) ? clean : null;
}

export function hashRecoveryCode(code: string): string {
  return createHash("sha256").update(normaliseRecoveryCode(code) ?? code).digest("hex");
}

/** Whether what was typed looks like a recovery code rather than an app code. */
export function looksLikeRecoveryCode(typed: string): boolean {
  return normaliseRecoveryCode(typed) !== null && cleanCode(typed) === null;
}
