// Single source of truth for which releases a user may see or act on.
import type { Prisma } from "@/generated/prisma/client";
import { scopeFor } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";

export function releaseWhereFor(user: ScopedUser, action: string): Prisma.ReleaseWhereInput | null {
  const scope = scopeFor(user.grants, "releases", action);
  const base: Prisma.ReleaseWhereInput = { isDeleted: false };
  const own: Prisma.ReleaseWhereInput[] = [
    { requesterId: user.id },
    { managerId: user.id },
    { engineerId: user.id },
    { reviewerId: user.id },
    { uatOwnerId: user.id },
    { devHeadId: user.id },
    { qaManagerId: user.id },
    { createdById: user.id },
    // Custom release roles (Setup > Release roles).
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

export function oneReleaseWhere(user: ScopedUser, action: string, id: string): Prisma.ReleaseWhereInput | null {
  const where = releaseWhereFor(user, action);
  return where ? { AND: [where, { id }] } : null;
}
