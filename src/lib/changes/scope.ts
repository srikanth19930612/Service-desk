// Single source of truth for which changes a user may see or act on.
import type { Prisma } from "@/generated/prisma/client";
import { scopeFor } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";

export function changeWhereFor(user: ScopedUser, action: string): Prisma.ChangeWhereInput | null {
  const scope = scopeFor(user.grants, "changes", action);
  const base: Prisma.ChangeWhereInput = { isDeleted: false };
  // Anyone holding a role on the change counts as "own".
  const own: Prisma.ChangeWhereInput[] = [
    { requesterId: user.id },
    { ownerId: user.id },
    { managerId: user.id },
    { implementerId: user.id },
    { reviewerId: user.id },
    { lineManagerId: user.id },
    { uatOwnerId: user.id },
    { approverId: user.id },
    { createdById: user.id },
    // Custom change roles (Setup > Change roles).
    { roleHolders: { some: { userId: user.id } } },
  ];
  switch (scope) {
    case "ALL":
      return base;
    case "SITE":
      return { ...base, OR: [...own, { siteId: { in: user.siteIds } }] };
    case "GROUP":
      return { ...base, OR: [...own, { groupId: { in: user.groupIds } }] };
    case "OWN":
      return { ...base, OR: own };
    default:
      return null;
  }
}

export function oneChangeWhere(user: ScopedUser, action: string, id: string): Prisma.ChangeWhereInput | null {
  const where = changeWhereFor(user, action);
  return where ? { AND: [where, { id }] } : null;
}
