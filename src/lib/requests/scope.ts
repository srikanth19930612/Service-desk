// Single source of truth for which requests a user may see or act on.
// Every list, detail page, export, bulk action and attachment download goes through this.
import type { Prisma } from "@/generated/prisma/client";
import { scopeFor, type Grant } from "@/lib/permissions";
import type { RolePermissions } from "@/lib/projects/permissions";

export type ScopedUser = { id: string; grants: Grant[]; groupIds: string[]; siteIds: string[]; reporteeIds?: string[]; projectWide?: RolePermissions | null };

/** A request in no group and with no technician: the desk's unrouted queue. */
export const UNROUTED: Prisma.RequestWhereInput = { groupId: null, technicianId: null };

/**
 * Phase 504: a request in no group that a member of these groups works on. Everybody of the group
 * could open it until it was given to one of them; without this it was gone for the others from that
 * moment, for the one who gave it away too.
 */
export const heldByColleague = (groupIds: string[]): Prisma.RequestWhereInput => ({ groupId: null, technician: { technicianGroups: { some: { groupId: { in: groupIds } } } } });

/** Prisma filter for requests the user may perform `action` on, or null for no access at all. */
export function requestWhereFor(user: ScopedUser, action: string, options: { includeArchived?: boolean } = {}): Prisma.RequestWhereInput | null {
  const scope = scopeFor(user.grants, "requests", action);
  // Archived requests are read-only: only "view" reaches them, unless the caller is restoring one.
  const base: Prisma.RequestWhereInput = action === "view" || options.includeArchived ? { isDeleted: false } : { isDeleted: false, archivedAt: null };
  // People always see requests they raised (for themselves or someone else) or are assigned to,
  // and can read (only read) requests shared with them and, when allowed on their record,
  // their direct reports' requests.
  const own: Prisma.RequestWhereInput[] = [
    { requesterId: user.id },
    { createdById: user.id },
    { technicianId: user.id },
    ...(action === "view" ? [{ shares: { some: { userId: user.id } } }] : []),
    ...(action === "view" && user.reporteeIds?.length ? [{ requesterId: { in: user.reporteeIds } }] : []),
  ];
  switch (scope) {
    case "ALL":
      return base;
    case "SITE":
      return { ...base, OR: [...own, { siteId: { in: user.siteIds } }] };
    case "GROUP":
      // Requests no one has routed yet (no group, no technician) are every group's to pick up, so a
      // portal request without a template, category or rule group still reaches the desk. Deleting
      // stays limited to the technician's own groups.
      return { ...base, OR: [...own, { groupId: { in: user.groupIds } }, ...(action === "delete" ? [] : [UNROUTED, ...(user.groupIds.length ? [heldByColleague(user.groupIds)] : [])])] };
    case "OWN":
      return { ...base, OR: own };
    default:
      return null;
  }
}

/** Same as requestWhereFor but also matching one request id (for detail pages and actions). */
export function oneRequestWhere(user: ScopedUser, action: string, id: string, options: { includeArchived?: boolean } = {}): Prisma.RequestWhereInput | null {
  const where = requestWhereFor(user, action, options);
  return where ? { AND: [where, { id }] } : null;
}
