// Phase 417: the accounts an access review looks at, and the record that one was done.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { CHANGE_REQUESTER_ROLE } from "@/lib/permissions";
import { accessFlags, setupAreasOf, summarize, type AccessFlag } from "./review";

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
      roles: { select: { role: { select: { name: true, permissions: { select: { module: true, action: true } } } } } },
    },
  });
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
      roles: u.roles.map((r) => r.role.name).sort((a, b) => a.localeCompare(b)),
      ...facts,
      flags: accessFlags(facts, now),
    };
  });
  // A stable sort: flagged accounts first, each half still by name.
  return rows.sort((a, b) => Number(b.flags.length > 0) - Number(a.flags.length > 0));
}

/** The newest recorded review; null: none yet. */
export const lastReview = () => db.accessReview.findFirst({ orderBy: { createdAt: "desc" }, select: { createdAt: true, reviewerName: true } });

export const reviewHistory = (take = 20) => db.accessReview.findMany({ orderBy: { createdAt: "desc" }, take });

/** Records that `reviewer` looked through the accounts as they are now. */
export async function recordReview(reviewer: { id: string; name: string }, note: string | null, now = new Date()) {
  const summary = summarize(await accessRows(now));
  const review = await db.accessReview.create({
    data: { reviewedById: reviewer.id, reviewerName: reviewer.name.slice(0, 200), note: note?.trim() ? note.trim().slice(0, 1000) : null, summary: summary as unknown as Prisma.InputJsonValue, createdAt: now },
  });
  await audit({ actorId: reviewer.id, action: "access_review.recorded", entityType: "AccessReview", entityId: review.id, changes: summary as unknown as Prisma.InputJsonValue });
  return review;
}
