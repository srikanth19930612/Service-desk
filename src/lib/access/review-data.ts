// Phase 417: the accounts an access review looks at, and the record that one was done.
// Phase 430: the API keys that still work are looked at in the same review.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { CHANGE_REQUESTER_ROLE } from "@/lib/permissions";
import { placesText } from "@/lib/vault/access";
import { LEVELS } from "@/lib/vault/levels";
import { accessFlags, keyFlags, setupAreasOf, summarize, type AccessFlag, type KeyFlag } from "./review";

/** Roles every requester may hold: they open the portal and nothing in the console. */
const PORTAL_ROLES = ["Requester", CHANGE_REQUESTER_ROLE];

export type AccessRow = {
  id: string;
  name: string;
  email: string;
  userType: "TECHNICIAN" | "REQUESTER";
  roles: string[];
  setupAreas: string[];
  hasPassword: boolean;
  hasMicrosoft: boolean;
  twoFactor: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
  flags: AccessFlag[];
};

/**
 * Every active account someone can sign in to that can do more than a requester: the technicians, and any requester
 * holding a role besides the portal's own. Flagged accounts first, then by name.
 */
export async function accessRows(now = new Date()): Promise<AccessRow[]> {
  const users = await db.user.findMany({
    where: {
      isActive: true,
      // Kept as a contact only: nobody can sign in to it.
      loginEnabled: true,
      anonymizedAt: null,
      OR: [{ userType: "TECHNICIAN" }, { roles: { some: { role: { name: { notIn: PORTAL_ROLES } } } } }],
    },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      userType: true,
      passwordHash: true,
      entraOid: true,
      totpEnabledAt: true,
      createdAt: true,
      lastLoginAt: true,
      roles: { select: { role: { select: { name: true, permissions: { select: { module: true, action: true, scope: true } } } } } },
      passwordAccess: { select: { level: true, allSites: true, customerIds: true, siteIds: true } },
    },
  });
  // Phase 512: access to Passwords given to the person themself stands beside their roles.
  const passwords = new Map(await Promise.all(users.flatMap((u) => (u.passwordAccess && u.userType === "TECHNICIAN" ? [placesText(u.passwordAccess).then((where) => [u.id, `Passwords: ${LEVELS[u.passwordAccess!.level]} (${where})`] as const)] : []))));
  const rows = users.map((u): AccessRow => {
    const facts = {
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
      hasPassword: Boolean(u.passwordHash),
      hasMicrosoft: Boolean(u.entraOid),
      twoFactor: Boolean(u.totpEnabledAt),
      setupAreas: setupAreasOf(u.roles.flatMap((r) => r.role.permissions)),
    };
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      userType: u.userType === "TECHNICIAN" ? "TECHNICIAN" : "REQUESTER",
      roles: [...u.roles.map((r) => r.role.name).sort((a, b) => a.localeCompare(b)), ...(passwords.has(u.id) ? [passwords.get(u.id)!] : [])],
      ...facts,
      flags: accessFlags(facts, now),
    };
  });
  // A stable sort: flagged accounts first, each half still by name.
  return rows.sort((a, b) => Number(b.flags.length > 0) - Number(a.flags.length > 0));
}

export type KeyRow = {
  id: string;
  name: string;
  /** The start of the key, as Setup > API keys shows it. The key itself is not kept anywhere. */
  prefix: string;
  scopes: string[];
  actsAs: { id: string; name: string };
  ownerCanUse: boolean;
  madeBy: string | null;
  createdAt: Date;
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  flags: KeyFlag[];
};

/**
 * Every API key that still works: not revoked and not past its end. A key whose person was switched off is listed
 * too, since it opens again with them. Flagged keys first, then by name.
 */
export async function accessKeys(now = new Date()): Promise<KeyRow[]> {
  const keys = await db.apiKey.findMany({
    where: { revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      prefix: true,
      scopes: true,
      createdAt: true,
      expiresAt: true,
      lastUsedAt: true,
      user: { select: { id: true, name: true, isActive: true, userType: true } },
      createdBy: { select: { name: true } },
    },
  });
  const rows = keys.map((k): KeyRow => {
    const ownerCanUse = k.user.isActive && k.user.userType === "TECHNICIAN";
    return {
      id: k.id,
      name: k.name,
      prefix: k.prefix,
      scopes: k.scopes,
      actsAs: { id: k.user.id, name: k.user.name },
      ownerCanUse,
      madeBy: k.createdBy?.name ?? null,
      createdAt: k.createdAt,
      expiresAt: k.expiresAt,
      lastUsedAt: k.lastUsedAt,
      flags: keyFlags({ createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, expiresAt: k.expiresAt, ownerCanUse }, now),
    };
  });
  return rows.sort((a, b) => Number(b.flags.length > 0) - Number(a.flags.length > 0));
}

/** The newest recorded review; null: none yet. */
export const lastReview = () => db.accessReview.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true, reviewerName: true } });

export const reviewHistory = (take = 20) => db.accessReview.findMany({ orderBy: { createdAt: "desc" }, take });

/** Records that `reviewer` looked through the accounts and the API keys as they are now. */
export async function recordReview(reviewer: { id: string; name: string }, note: string | null, now = new Date()) {
  const summary = summarize(await accessRows(now), await accessKeys(now));
  const review = await db.accessReview.create({
    data: { reviewedById: reviewer.id, reviewerName: reviewer.name.slice(0, 200), note: note?.trim() ? note.trim().slice(0, 1000) : null, summary: summary as unknown as Prisma.InputJsonValue, createdAt: now },
  });
  await audit({ actorId: reviewer.id, action: "access_review.recorded", entityType: "AccessReview", entityId: review.id, changes: summary as unknown as Prisma.InputJsonValue });
  return review;
}
