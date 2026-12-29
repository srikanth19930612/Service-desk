// Phase 164: two-factor sign-in. After the right password, a person who uses it (or must) is
// not signed in yet: a sealed cookie holds the half-finished sign-in for 10 minutes while they
// type the code from their authenticator app, or one of their recovery codes.
import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { qrMatrix } from "@/lib/labels/qr";
import { openSecret, sealSecret } from "@/lib/secret-box";
import { getSetting } from "@/lib/settings";
import { clearCodeFailures, codeHoldMinutes, recordCodeFailure, waitText } from "./throttle";
import { hashRecoveryCode, looksLikeRecoveryCode, matchTotp, newRecoveryCodes, OTPAUTH_QR_MAX, otpauthUri } from "./totp";
import { twoFactorRequired, twoFactorStage, type TwoFactorStage } from "./two-factor-rule";
import { hashToken } from "./session-token";
import { hasSetupRights } from "./setup-rights";
import { mailOwner } from "./owner-mail";
import { loadUserContext } from "./user-context";

/** The half-finished sign-in, only ever sent to the sign-in pages. */
export const PENDING_COOKIE = "sd_2fa";
export const PENDING_PATH = "/login";
export const PENDING_MINUTES = 10;
/** A secret being set up in My account, before its first code was accepted. */
export const SETUP_COOKIE = "sd_2fa_setup";
export const SETUP_PATH = "/account";
export const SETUP_MINUTES = 15;

type TwoFactorUser = { id: string; passwordHash: string | null; totpSecret: string | null; totpEnabledAt: Date | null };

/**
 * Ties a half-finished sign-in to the account as it was: a new password, or two-factor turned on,
 * off or reset since, and the cookie no longer works.
 */
export function accountFingerprint(u: Pick<TwoFactorUser, "passwordHash" | "totpSecret" | "totpEnabledAt">) {
  return createHash("sha256").update(`${u.passwordHash ?? ""}|${u.totpSecret ?? ""}|${u.totpEnabledAt?.getTime() ?? ""}`).digest("hex").slice(0, 24);
}

export type PendingSignIn = {
  /** The account. */
  u: string;
  /** When the password was accepted. */
  at: number;
  /** Where to go once signed in (already checked to be a path of this site). */
  next: string | null;
  fp: string;
  /**
   * The secret offered for setting the app up, when the account must use two-factor and has not.
   * SEC-31: made only once `mailed` is proved, never at the password step.
   */
  cand?: string;
  /** SEC-31: the hash of the code mailed to the account's address, still to be typed. */
  mc?: string;
  /** SEC-31: the code from the mail was typed: whoever is signing in also reads the owner's mail. */
  mailed?: true;
};

/** How the half-finished sign-in's cookie is set, at the password step and after the mailed code. */
export const pendingCookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: PENDING_PATH,
  maxAge: PENDING_MINUTES * 60,
});

/**
 * SEC-31: setting the app up at sign-in needs more than the password, or whoever has the password
 * first binds their own phone to the account. The owner is mailed a code, typed on the sign-in
 * page in the same browser; only then is the app's secret made and shown.
 */
export const SETUP_MAIL_SUBJECT = "Your code to set up two-factor sign-in";
/** Setup mails per account in 15 minutes: someone with the password cannot flood the owner. */
export const SETUP_MAIL_LIMIT = { max: 3, minutes: 15 } as const;
const SETUP_MAIL_KIND = "setup-mail";

const mailCodeHash = (userId: string, code: string) => createHash("sha256").update(`setup-mail|${userId}|${code}`).digest("hex");

/** True when the typed code is the one mailed for this half-finished sign-in. */
export function mailCodeMatches(pending: Pick<PendingSignIn, "u" | "mc">, typed: string) {
  const digits = typed.replace(/[\s-]/g, "");
  if (!pending.mc || !/^\d{8}$/.test(digits)) return false;
  const a = Buffer.from(mailCodeHash(pending.u, digits), "hex");
  const b = Buffer.from(pending.mc, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Mails the owner an eight-digit code for setting the app up, and returns its hash for the
 * half-finished sign-in; null when three were mailed in the last 15 minutes.
 */
export async function mailSetupCode(userId: string): Promise<string | null> {
  const since = new Date(Date.now() - SETUP_MAIL_LIMIT.minutes * 60_000);
  if ((await db.authAttempt.count({ where: { kind: SETUP_MAIL_KIND, ip: userId, createdAt: { gt: since } } })) >= SETUP_MAIL_LIMIT.max) return null;
  await db.authAttempt.create({ data: { kind: SETUP_MAIL_KIND, ip: userId } });
  const code = String(randomInt(0, 100_000_000)).padStart(8, "0");
  await mailOwner(userId, SETUP_MAIL_SUBJECT, [
    "Someone signed in to your Service Desk account with your password. Your organisation asks you to use two-factor sign-in, which is not set up for your account yet.",
    `To set it up, enter this code on the sign-in page, in the browser where you signed in: ${code.slice(0, 4)} ${code.slice(4)}. It works for ${PENDING_MINUTES} minutes.`,
    "If this was not you, do not give the code to anyone: whoever signed in knows your password. Choose a new password at once with \"Forgot password\" on the sign-in page, and tell your administrator.",
  ]);
  return mailCodeHash(userId, code);
}

export function sealPending(p: PendingSignIn): string {
  return sealSecret(JSON.stringify(p));
}

/** The half-finished sign-in from its cookie; null when missing, forged or older than 10 minutes. */
export function openPending(cookie: string | undefined, now = Date.now()): PendingSignIn | null {
  if (!cookie) return null;
  try {
    const p = JSON.parse(openSecret(cookie)) as PendingSignIn;
    if (typeof p.u !== "string" || typeof p.at !== "number" || typeof p.fp !== "string") return null;
    if (now - p.at > PENDING_MINUTES * 60_000 || p.at > now + 60_000) return null;
    return p;
  } catch {
    return null;
  }
}

/**
 * A secret being set up in My account, for its owner only. `confirmed`: the session (its token's
 * hash) in which the owner signed in at Microsoft for this set-up, so it needs no password (Phase 515).
 */
export type SetupInProgress = { u: string; at: number; secret: string; confirmed?: string };

/** Options for the cookie `sealSetup` makes. */
export const setupCookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: SETUP_PATH, maxAge: SETUP_MINUTES * 60 });

export function sealSetup(s: SetupInProgress): string {
  return sealSecret(JSON.stringify(s));
}

/** The set-up in progress, from its cookie; null unless it is this person's and under 15 minutes old. */
function readSetup(cookie: string | undefined, userId: string, now: number): SetupInProgress | null {
  if (!cookie) return null;
  try {
    const s = JSON.parse(openSecret(cookie)) as SetupInProgress;
    if (s.u !== userId || typeof s.secret !== "string" || typeof s.at !== "number" || now - s.at > SETUP_MINUTES * 60_000 || s.at > now + 60_000) return null;
    return s;
  } catch {
    return null;
  }
}

/** The secret being set up; null when no set-up of this person's is in progress. */
export function openSetup(cookie: string | undefined, userId: string, now = Date.now()): string | null {
  return readSetup(cookie, userId, now)?.secret ?? null;
}

/** Whether the owner confirmed this set-up with Microsoft, in this very session (its token). */
export function setupConfirmed(cookie: string | undefined, userId: string, sessionToken: string | undefined, now = Date.now()): boolean {
  const confirmed = readSetup(cookie, userId, now)?.confirmed;
  return typeof confirmed === "string" && Boolean(sessionToken) && confirmed === hashToken(sessionToken!);
}

/** Whether the rule in Setup asks this account for a code. */
export async function requiredForUser(userId: string, userType: string) {
  const { required } = await getSetting("twoFactor");
  if (required === "none") return false;
  const context = await loadUserContext(userId);
  return twoFactorRequired(required, { userType, admin: hasSetupRights(context?.grants ?? []) });
}

export async function stageFor(user: { id: string; userType: string; totpSecret: string | null }): Promise<TwoFactorStage> {
  return twoFactorStage(Boolean(user.totpSecret), await requiredForUser(user.id, user.userType));
}

/** The QR code for an authenticator app, as an image address (the page's CSP allows data: images). */
export async function qrDataUrl(secret: string, account: string, issuer: string): Promise<string | null> {
  // The asset labels' QR helper; one path per row of dark modules, with a quiet zone of four.
  // Should the link still not fit, the page offers only the key to type.
  let rows: boolean[][];
  try {
    rows = qrMatrix(otpauthUri(secret, account, issuer), OTPAUTH_QR_MAX);
  } catch {
    return null;
  }
  const size = rows.length + 8;
  const path = rows.map((row, y) => row.map((dark, x) => (dark ? `M${x + 4} ${y + 4}h1v1h-1z` : "")).join("")).join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

export type CodeCheck = { ok: true; method: "app" | "recovery"; left: number } | { ok: false; error: string };

export const CODE_TEXT = {
  wrong: "That code is not right. Check that the time on your phone is set automatically, or use one of your recovery codes.",
  unreadable: "Codes from your app cannot be checked at the moment. Use one of your recovery codes, or ask an administrator to reset two-factor sign-in for you.",
} as const;

/** SEC-30: the answer while codes are held back, with the real wait (holds grow within a day). */
export const heldText = (minutes: number) => `Too many wrong codes. Wait ${waitText(minutes)}, then try again.`;

/**
 * Where a wrong code (or password) was typed: at sign-in, after the right password, or in
 * My account, from a signed-in session. The owner's mail says which, and what to do.
 */
export type CodeWhere = "sign-in" | "account";

/**
 * SEC-30: counts a wrong code, or a wrong password the code limit guards. The time it starts a
 * hold, it is audited and the owner is mailed, once per hold rather than once per guess: at
 * sign-in the right password was typed first, so the mail says the password is known, and a new
 * one (by "Forgot password") both shuts that person out and lifts the hold.
 */
export async function countWrongCode(userId: string, ip: string | null, where: CodeWhere) {
  const result = await recordCodeFailure(userId);
  if (!result.held) return;
  const wait = waitText(result.minutes);
  await audit({ actorId: userId, action: "two_factor.held_back", entityType: "User", entityId: userId, ipAddress: ip, changes: { where, minutes: result.minutes, holdsToday: result.holds } });
  await mailOwner(userId, HELD_SUBJECT, [
    where === "sign-in"
      ? `Several wrong two-factor codes were typed while signing in to your Service Desk account. That step comes after the password, so whoever typed them knows your password. Codes are held back for ${wait}.`
      : `Several wrong two-factor codes or passwords were typed in My account, in a session signed in to your Service Desk account. Codes and password changes there are held back for ${wait}.`,
    where === "sign-in"
      ? "If this was not you, choose a new password at once with \"Forgot password\" on the sign-in page: that shuts them out and lifts the hold. Then tell your administrator."
      : "If this was not you, someone may be using a session left signed in. Choose a new password with \"Forgot password\" on the sign-in page, which signs out every session and lifts the hold, and tell your administrator.",
  ]);
}

export const HELD_SUBJECT = "Wrong codes on your Service Desk account";

/**
 * Checks a code typed by the account's owner: one from the app (each 30-second code works once)
 * or a recovery code (each works once, then is gone). Wrong codes count towards the account's
 * limit wherever they were typed.
 */
export async function checkCode(userId: string, typed: string, ip: string | null, where: CodeWhere): Promise<CodeCheck> {
  const held = await codeHoldMinutes(userId);
  if (held) return { ok: false, error: heldText(held) };
  const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { totpSecret: true, recoveryCodes: true } });
  if (!user.totpSecret) return { ok: false, error: CODE_TEXT.wrong };

  if (looksLikeRecoveryCode(typed)) {
    const hash = hashRecoveryCode(typed);
    if (user.recoveryCodes.includes(hash)) {
      const left = user.recoveryCodes.filter((h) => h !== hash);
      // Only while the code is still there: two sign-ins with the same code cannot both pass.
      const { count } = await db.user.updateMany({ where: { id: userId, recoveryCodes: { has: hash } }, data: { recoveryCodes: left } });
      if (count === 1) {
        await clearCodeFailures(userId);
        return { ok: true, method: "recovery", left: left.length };
      }
    }
  } else {
    let secret: string;
    try {
      secret = openSecret(user.totpSecret);
    } catch {
      return { ok: false, error: CODE_TEXT.unreadable };
    }
    const step = matchTotp(secret, typed);
    if (step !== null) {
      // Only a step later than the last one accepted: a code seen over someone's shoulder, or
      // sent twice at once, does not sign in again.
      const { count } = await db.user.updateMany({ where: { id: userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] }, data: { totpLastStep: step } });
      if (count === 1) {
        await clearCodeFailures(userId);
        return { ok: true, method: "app", left: user.recoveryCodes.length };
      }
    }
  }
  await audit({ actorId: userId, action: "two_factor.code_failed", entityType: "User", entityId: userId, ipAddress: ip });
  await countWrongCode(userId, ip, where);
  return { ok: false, error: CODE_TEXT.wrong };
}

/** Checks the first code from an app being set up, against the secret it was just given. */
export async function checkSetupCode(userId: string, secret: string, typed: string, ip: string | null, where: CodeWhere): Promise<{ ok: true; step: number } | { ok: false; error: string }> {
  const held = await codeHoldMinutes(userId);
  if (held) return { ok: false, error: heldText(held) };
  const step = matchTotp(secret, typed);
  if (step !== null) return { ok: true, step };
  await audit({ actorId: userId, action: "two_factor.code_failed", entityType: "User", entityId: userId, ipAddress: ip });
  await countWrongCode(userId, ip, where);
  return { ok: false, error: "That code is not right. Scan the QR code again (or type the key), then enter the code the app shows now." };
}

/**
 * Turns two-factor sign-in on with a secret the app has just proved it holds (a code for `step`
 * was accepted), and returns the new recovery codes, shown once and never again.
 */
export async function turnOn(userId: string, secret: string, step: number, ip: string | null) {
  const codes = newRecoveryCodes();
  // Only while it is still off: a second submit (another tab, a double click) changes nothing,
  // so the codes shown first stay the ones that work.
  const { count } = await db.user.updateMany({
    where: { id: userId, totpSecret: null },
    data: { totpSecret: sealSecret(secret), totpEnabledAt: new Date(), totpLastStep: step, recoveryCodes: codes.map(hashRecoveryCode) },
  });
  if (count !== 1) return null;
  await audit({ actorId: userId, action: "two_factor.enabled", entityType: "User", entityId: userId, ipAddress: ip });
  await mailOwner(userId, "Two-factor sign-in is on", [
    "Two-factor sign-in was turned on for your Service Desk account. From now on, signing in with your password also asks for a code from your authenticator app.",
    "If this was not you, tell your administrator at once.",
  ]);
  return codes;
}

/** New recovery codes in place of the old ones, which stop working. */
export async function replaceRecoveryCodes(userId: string, ip: string | null) {
  const codes = newRecoveryCodes();
  await db.user.update({ where: { id: userId }, data: { recoveryCodes: codes.map(hashRecoveryCode) } });
  await audit({ actorId: userId, action: "two_factor.codes_replaced", entityType: "User", entityId: userId, ipAddress: ip });
  return codes;
}

/**
 * Turns two-factor sign-in off: by its owner (My account), or by an administrator for someone who
 * lost their phone and codes, which also signs that person out everywhere. Passwords opened with a
 * code from the app that is gone close at once, in every browser.
 */
export async function turnOff(userId: string, by: { actorId: string; ip: string | null }) {
  const reset = by.actorId !== userId;
  await db.user.update({ where: { id: userId }, data: { totpSecret: null, totpEnabledAt: null, totpLastStep: null, recoveryCodes: [] } });
  if (reset) await db.session.deleteMany({ where: { userId } });
  else await db.session.updateMany({ where: { userId, vaultUnlockedUntil: { not: null } }, data: { vaultUnlockedUntil: null } });
  await clearCodeFailures(userId);
  await audit({ actorId: by.actorId, action: reset ? "two_factor.reset" : "two_factor.disabled", entityType: "User", entityId: userId, ipAddress: by.ip });
  await mailOwner(userId, reset ? "Two-factor sign-in was reset" : "Two-factor sign-in is off", [
    reset
      ? "An administrator reset two-factor sign-in for your Service Desk account, and you were signed out. Sign in again; if your organisation requires it, you will be mailed a code to set up your authenticator app again."
      : "Two-factor sign-in was turned off for your Service Desk account. Signing in now needs only your password.",
    "If you did not ask for this, tell your administrator at once.",
  ]);
}

/** Tells the owner a recovery code was used, and how many are left. */
export async function mailRecoveryUsed(userId: string, left: number) {
  await mailOwner(userId, "A recovery code was used", [
    `One of your recovery codes was used to sign in to your Service Desk account. ${left} ${left === 1 ? "is" : "are"} left.`,
    left <= 3 ? "Make new recovery codes in My account before you run out." : "Each code works once.",
    "If this was not you, tell your administrator at once.",
  ]);
}
