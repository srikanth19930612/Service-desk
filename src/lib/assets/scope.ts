// Single source of truth for which assets a user may see or act on.
// Assets have no technician group, so a GROUP grant is treated like SITE (the user's sites).
import type { Prisma } from "@/generated/prisma/client";
import { scopeFor } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";

export function assetWhereFor(user: ScopedUser, action: string): Prisma.AssetWhereInput | null {
  const scope = scopeFor(user.grants, "assets", action);
  const base: Prisma.AssetWhereInput = { isDeleted: false };
  const own: Prisma.AssetWhereInput[] = [{ userId: user.id }, { createdById: user.id }];
  switch (scope) {
    case "ALL":
      return base;
    case "SITE":
    case "GROUP":
      return { ...base, OR: [...own, { siteId: { in: user.siteIds } }] };
    case "OWN":
      return { ...base, OR: own };
    default:
      return null;
  }
}

export function oneAssetWhere(user: ScopedUser, action: string, id: string): Prisma.AssetWhereInput | null {
  const where = assetWhereFor(user, action);
  return where ? { AND: [where, { id }] } : null;
}
