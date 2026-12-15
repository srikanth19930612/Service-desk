// Phase 362: each person's layout of the portal's catalog, kept on their own user record in the
// value that holds their lists' display densities (list-refresh-store.ts), under its own key.
// Server only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { catalogViewOf, isCatalogView, withCatalogView, type CatalogView } from "@/lib/portal-catalog-view";

/** This person's layout of the catalog (the rows it always had, unless they chose another). */
export async function catalogViewFor(userId: string): Promise<CatalogView> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { listDensity: true } });
  return catalogViewOf(user?.listDensity);
}

/**
 * Saves this person's layout, under their row's lock so a density saved at the same moment stays.
 * Anything but one of the three layouts is refused and nothing is written; false then.
 */
export async function saveCatalogView(userId: string, view: unknown): Promise<boolean> {
  if (!isCatalogView(view)) return false;
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR NO KEY UPDATE`;
    const user = await tx.user.findUnique({ where: { id: userId }, select: { listDensity: true } });
    if (!user) return;
    await tx.user.update({ where: { id: userId }, data: { listDensity: withCatalogView(user.listDensity, view) as Prisma.InputJsonValue } });
  });
  return true;
}
