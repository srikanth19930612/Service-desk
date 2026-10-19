// Builds a user's permission context (grants, groups, sites) from the database.
// Shared by the web session and background jobs that act for a user (scheduled reports).
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  userType: "REQUESTER" | "TECHNICIAN";
  siteId: string | null;
  grants: Grant[];
  groupIds: string[];
  /** Sites the user works in: their own site plus any site-restricted role assignments. */
  siteIds: string[];
  /** Direct reports whose requests the user may read (empty unless allowed on their record). */
  reporteeIds?: string[];
};

export const USER_CONTEXT_INCLUDE = {
  roles: { include: { role: { include: { permissions: true } } } },
  technicianGroups: { select: { groupId: true } },
  directReports: { select: { id: true } },
} as const;

type UserWithRoles = {
  id: string;
  email: string;
  name: string;
  userType: "REQUESTER" | "TECHNICIAN";
  siteId: string | null;
  roles: { siteId: string | null; role: { permissions: { module: string; action: string; scope: Grant["scope"] }[] } }[];
  technicianGroups: { groupId: string }[];
  seesReporteeRequests?: boolean;
  directReports?: { id: string }[];
};

export function toCurrentUser(user: UserWithRoles): CurrentUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    userType: user.userType,
    siteId: user.siteId,
    grants: user.roles.flatMap((ur) => ur.role.permissions.map((p) => ({ module: p.module, action: p.action, scope: p.scope }))),
    groupIds: user.technicianGroups.map((g) => g.groupId),
    siteIds: [...new Set([user.siteId, ...user.roles.map((r) => r.siteId)].filter((x): x is string => Boolean(x)))],
    reporteeIds: user.seesReporteeRequests ? (user.directReports ?? []).map((r) => r.id) : [],
  };
}

/** The context of an active, sign-in-enabled user, or null. */
export async function loadUserContext(userId: string): Promise<CurrentUser | null> {
  const user = await db.user.findUnique({ where: { id: userId }, include: USER_CONTEXT_INCLUDE });
  if (!user || !user.isActive || !user.loginEnabled) return null;
  return toCurrentUser(user);
}
