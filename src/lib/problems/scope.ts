// Single source of truth for which problems a user may see or act on.
import type { Prisma } from "@/generated/prisma/client";
import { scopeFor } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";

export function problemWhereFor(user: ScopedUser, action: string): Prisma.ProblemWhereInput | null {
  const scope = scopeFor(user.grants, "problems", action);
  const base: Prisma.ProblemWhereInput = { isDeleted: false };
  const own: Prisma.ProblemWhereInput[] = [{ technicianId: user.id }, { reportedById: user.id }, { createdById: user.id }];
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

export function oneProblemWhere(user: ScopedUser, action: string, id: string): Prisma.ProblemWhereInput | null {
  const where = problemWhereFor(user, action);
  return where ? { AND: [where, { id }] } : null;
}
