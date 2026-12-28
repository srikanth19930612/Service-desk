// Builds a user's permission context (grants, groups, sites) from the database.
// Shared by the web session and background jobs that act for a user (scheduled reports).
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { mergePermissions, type RolePermissions } from "@/lib/projects/permissions";
import { accessGrants, type OwnAccess } from "@/lib/vault/levels";

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  userType: "REQUESTER" | "TECHNICIAN";
  siteId: string | null;
  /** The person's own time zone (My account), or null for the organisation's. */
  timeZone?: string | null;
  /** Phase 360: the token of the person's profile picture (in its address), or null without one. */
  avatarVersion?: string | null;
  grants: Grant[];
  /** SEC-37: they hold Setup rights that do not count from where they are now (SETUP_ALLOWED_ADDRESSES). */
  setupAway?: boolean;
  groupIds: string[];
  /** Sites the user works in: their own site plus any site-restricted role assignments. */
  siteIds: string[];
  /** Direct reports whose requests the user may read (empty unless allowed on their record). */
  reporteeIds?: string[];
  /** What the person's "all projects" project roles let them do on every project, or null. */
  projectWide?: RolePermissions | null;
  /** Phase 512: their own access to Passwords, beside what a role gives. */
  passwordAccess?: OwnAccess | null;
};

export const USER_CONTEXT_INCLUDE = {
  roles: { include: { role: { include: { permissions: true } } } },
  technicianGroups: { select: { groupId: true } },
  directReports: { select: { id: true } },
  passwordAccess: { select: { level: true, allSites: true, customerIds: true, siteIds: true } },
  // Project roles whose holders see every project.
  projectMemberships: { where: { role: { visibility: "ALL_PROJECTS" }, project: { isDeleted: false } }, select: { role: { select: { permissions: true } } } },
} as const;

type UserWithRoles = {
  id: string;
  email: string;
  name: string;
  userType: "REQUESTER" | "TECHNICIAN";
  siteId: string | null;
  timeZone?: string | null;
  avatarVersion?: string | null;
  roles: { siteId: string | null; role: { permissions: { module: string; action: string; scope: Grant["scope"] }[] } }[];
  technicianGroups: { groupId: string }[];
  seesReporteeRequests?: boolean;
  directReports?: { id: string }[];
  projectMemberships?: { role: { permissions: unknown } }[];
  passwordAccess?: OwnAccess | null;
};

export function toCurrentUser(user: UserWithRoles): CurrentUser {
  // Only a technician's: someone made a requester again keeps no way into Passwords.
  const passwordAccess = user.userType === "TECHNICIAN" ? (user.passwordAccess ?? null) : null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    userType: user.userType,
    siteId: user.siteId,
    timeZone: user.timeZone ?? null,
    avatarVersion: user.avatarVersion ?? null,
    grants: [...user.roles.flatMap((ur) => ur.role.permissions.map((p) => ({ module: p.module, action: p.action, scope: p.scope }))), ...accessGrants(passwordAccess)],
    passwordAccess,
    groupIds: user.technicianGroups.map((g) => g.groupId),
    siteIds: [...new Set([user.siteId, ...user.roles.map((r) => r.siteId)].filter((x): x is string => Boolean(x)))],
    reporteeIds: user.seesReporteeRequests ? (user.directReports ?? []).map((r) => r.id) : [],
    projectWide: user.projectMemberships?.length ? mergePermissions(user.projectMemberships.map((m) => m.role.permissions)) : null,
  };
}

/** The context of an active, sign-in-enabled user, or null. */
export async function loadUserContext(userId: string): Promise<CurrentUser | null> {
  const user = await db.user.findUnique({ where: { id: userId }, include: USER_CONTEXT_INCLUDE });
  if (!user || !user.isActive || !user.loginEnabled) return null;
  return toCurrentUser(user);
}
