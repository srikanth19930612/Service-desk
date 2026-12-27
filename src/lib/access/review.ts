// Phase 417: the access review. Who can use the desk, with what rights and when they last signed
// in, and which accounts deserve a second look. Phase 430 adds the API keys: what other systems
// sign in with is access too. The rules here are pure; review-data.ts reads the accounts and the
// keys and records a review.

/** A review is due this many days after the last one. */
import { isSetupGrant, type Grant } from "@/lib/auth/setup-rights";

export const REVIEW_EVERY_DAYS = 90;
/** An account nobody signed in to for this long is flagged. */
export const STALE_DAYS = 90;
/** A new account may wait this long for its first sign-in before it is flagged. */
export const NEW_ACCOUNT_DAYS = 30;

const DAY_MS = 86_400_000;

export type AccessFacts = {
  createdAt: Date;
  lastLoginAt: Date | null;
  hasPassword: boolean;
  hasMicrosoft: boolean;
  twoFactor: boolean;
  /** The Setup areas their roles open, as labels; empty: none. */
  setupAreas: string[];
};

export const ACCESS_FLAGS = ["setupNoTwoFactor", "stale", "never", "noSignIn"] as const;
export type AccessFlag = (typeof ACCESS_FLAGS)[number];

export const FLAG_LABELS: Record<AccessFlag, string> = {
  setupNoTwoFactor: "Setup rights without two-factor",
  stale: `No sign-in for ${STALE_DAYS} days`,
  never: "Never signed in",
  noSignIn: "No way to sign in",
};

/** What deserves a second look on one account. Pure. */
export function accessFlags(f: AccessFacts, now: Date): AccessFlag[] {
  const flags: AccessFlag[] = [];
  // Microsoft asks its own second factor; a password here is only as strong as the desk's.
  if (f.setupAreas.length && f.hasPassword && !f.twoFactor) flags.push("setupNoTwoFactor");
  if (f.lastLoginAt) {
    if (now.getTime() - f.lastLoginAt.getTime() > STALE_DAYS * DAY_MS) flags.push("stale");
  } else if (now.getTime() - f.createdAt.getTime() > NEW_ACCOUNT_DAYS * DAY_MS) {
    flags.push("never");
  }
  if (!f.hasPassword && !f.hasMicrosoft) flags.push("noSignIn");
  return flags;
}

export function signsInWith(f: Pick<AccessFacts, "hasPassword" | "hasMicrosoft">): string {
  if (f.hasPassword && f.hasMicrosoft) return "Password or Microsoft";
  if (f.hasPassword) return "Password";
  if (f.hasMicrosoft) return "Microsoft";
  return "—";
}

const AREA_LABELS: Record<string, string> = {
  "admin.organization": "Organization",
  "admin.users": "Users",
  "admin.helpdesk": "Helpdesk",
  "admin.automation": "Automation",
  "admin.templates": "Templates",
  "admin.portal": "Portal",
  "admin.data": "Data",
  "admin.assets": "Assets",
};

/** The Setup areas a set of permissions opens, as labels in Setup's own order (Phase 502: at the scope All only). Pure. */
export function setupAreasOf(permissions: Grant[]): string[] {
  const held = new Set(permissions.filter(isSetupGrant).map((p) => p.module));
  return Object.keys(AREA_LABELS)
    .filter((m) => held.has(m))
    .map((m) => AREA_LABELS[m]);
}

/** A key no system used for this long is flagged. */
export const KEY_STALE_DAYS = 90;
/** A new key may wait this long for its first call before it is flagged. */
export const KEY_NEW_DAYS = 30;

export type KeyFacts = {
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  /** The person it acts as is an active technician: the API refuses the key otherwise. */
  ownerCanUse: boolean;
};

export const KEY_FLAGS = ["ownerOff", "noEnd", "keyStale", "keyNever"] as const;
export type KeyFlag = (typeof KEY_FLAGS)[number];

export const KEY_FLAG_LABELS: Record<KeyFlag, string> = {
  ownerOff: "Its person is no longer an active technician",
  noEnd: "No end date",
  keyStale: `Not used for ${KEY_STALE_DAYS} days`,
  keyNever: "Never used",
};

/** What deserves a second look on one key that still works. Pure. */
export function keyFlags(f: KeyFacts, now: Date): KeyFlag[] {
  const flags: KeyFlag[] = [];
  // Refused today, and open again the day the person is switched back on: better revoked.
  if (!f.ownerCanUse) flags.push("ownerOff");
  if (!f.expiresAt) flags.push("noEnd");
  if (f.lastUsedAt) {
    if (now.getTime() - f.lastUsedAt.getTime() > KEY_STALE_DAYS * DAY_MS) flags.push("keyStale");
  } else if (now.getTime() - f.createdAt.getTime() > KEY_NEW_DAYS * DAY_MS) {
    flags.push("keyNever");
  }
  return flags;
}

export type KeySummary = { total: number; flagged: number; byFlag: Record<KeyFlag, number> };

export type ReviewSummary = {
  accounts: number;
  technicians: number;
  withSetupRights: number;
  flagged: number;
  byFlag: Record<AccessFlag, number>;
  /** The API keys that worked on the day (Phase 430); absent on a review recorded before the keys were part of it. */
  keys?: KeySummary;
};

/** The counts kept about the keys: no names here either. Pure. */
export function summarizeKeys(keys: { flags: KeyFlag[] }[]): KeySummary {
  const byFlag = Object.fromEntries(KEY_FLAGS.map((f) => [f, 0])) as Record<KeyFlag, number>;
  for (const k of keys) for (const f of k.flags) byFlag[f] += 1;
  return { total: keys.length, flagged: keys.filter((k) => k.flags.length).length, byFlag };
}

/** The counts a recorded review keeps: no names, so nothing in it needs erasing later. Pure. */
export function summarize(rows: { userType: string; setupAreas: string[]; flags: AccessFlag[] }[], keys?: { flags: KeyFlag[] }[]): ReviewSummary {
  const byFlag = Object.fromEntries(ACCESS_FLAGS.map((f) => [f, 0])) as Record<AccessFlag, number>;
  for (const r of rows) for (const f of r.flags) byFlag[f] += 1;
  return {
    accounts: rows.length,
    technicians: rows.filter((r) => r.userType === "TECHNICIAN").length,
    withSetupRights: rows.filter((r) => r.setupAreas.length).length,
    flagged: rows.filter((r) => r.flags.length).length,
    byFlag,
    ...(keys ? { keys: summarizeKeys(keys) } : {}),
  };
}

/** A stored summary read back; null when it is not one. Pure. */
export function readSummary(value: unknown): ReviewSummary | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<ReviewSummary>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  const stored = (v.byFlag ?? {}) as Partial<Record<AccessFlag, unknown>>;
  return {
    accounts: n(v.accounts),
    technicians: n(v.technicians),
    withSetupRights: n(v.withSetupRights),
    flagged: n(v.flagged),
    byFlag: Object.fromEntries(ACCESS_FLAGS.map((f) => [f, n(stored[f])])) as Record<AccessFlag, number>,
    ...(v.keys && typeof v.keys === "object" ? { keys: readKeys(v.keys) } : {}),
  };
}

function readKeys(value: object): KeySummary {
  const v = value as Partial<KeySummary>;
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : 0);
  const stored = (v.byFlag ?? {}) as Partial<Record<KeyFlag, unknown>>;
  return { total: n(v.total), flagged: n(v.flagged), byFlag: Object.fromEntries(KEY_FLAGS.map((f) => [f, n(stored[f])])) as Record<KeyFlag, number> };
}

/** Days since the last review, whole; null: none yet. Pure. */
export function daysSince(last: Date | null, now: Date): number | null {
  return last ? Math.max(0, Math.floor((now.getTime() - last.getTime()) / DAY_MS)) : null;
}
