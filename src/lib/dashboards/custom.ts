// Phase 374: custom dashboards of one's own. Who sees one is decided here only, for every page and
// action that reads or changes them:
// - its owner always;
// - every technician when it is PUBLIC;
// - when SHARED, the technicians it is shared with by name, and the members of the technician
//   groups it is shared with.
// Requesters see none. Only the owner edits, shares or deletes a dashboard; anyone who sees one
// may copy it into a private dashboard of their own. A dashboard goes with its owner's account.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { parseInstances, type Instance } from "./instances";
import { backgroundOf, widthOf, type DashboardBackground, type DashboardWidth } from "./look";

export type DashboardViewer = { id: string; userType: "REQUESTER" | "TECHNICIAN"; groupIds: string[] };

/** The custom dashboards the person may see (null: none at all). */
export function dashboardWhereFor(user: DashboardViewer): Prisma.DashboardWhereInput | null {
  if (user.userType !== "TECHNICIAN") return null;
  const sharedWith: Prisma.DashboardShareWhereInput[] = [{ userId: user.id }, ...(user.groupIds.length ? [{ groupId: { in: user.groupIds } }] : [])];
  return { OR: [{ ownerId: user.id }, { visibility: "PUBLIC" }, { visibility: "SHARED", shares: { some: { OR: sharedWith } } }] };
}

export type DashboardSummary = { id: string; name: string; visibility: "PRIVATE" | "PUBLIC" | "SHARED"; mine: boolean; ownerName: string };

/** The person's own custom dashboards, then those others made visible to them, each by name. */
export async function visibleDashboards(user: DashboardViewer): Promise<DashboardSummary[]> {
  const where = dashboardWhereFor(user);
  if (!where) return [];
  const rows = await db.dashboard.findMany({ where, orderBy: [{ name: "asc" }, { id: "asc" }], select: { id: true, name: true, visibility: true, ownerId: true, owner: { select: { name: true } } }, take: 200 });
  const out = rows.map((r) => ({ id: r.id, name: r.name, visibility: r.visibility, mine: r.ownerId === user.id, ownerName: r.owner.name }));
  return [...out.filter((d) => d.mine), ...out.filter((d) => !d.mine)];
}

export type CustomDashboard = {
  id: string;
  name: string;
  description: string | null;
  visibility: "PRIVATE" | "PUBLIC" | "SHARED";
  ownerId: string;
  ownerName: string;
  widgets: Instance[];
  mine: boolean;
  /** Phase 378 */
  width: DashboardWidth;
  background: DashboardBackground;
};

/** One custom dashboard the person may see, or null (also for one that does not exist). */
export async function dashboardFor(user: DashboardViewer, id: string): Promise<CustomDashboard | null> {
  const where = dashboardWhereFor(user);
  if (!where) return null;
  const row = await db.dashboard.findFirst({ where: { AND: [where, { id }] }, select: { id: true, name: true, description: true, visibility: true, ownerId: true, widgets: true, width: true, background: true, owner: { select: { name: true } } } });
  if (!row) return null;
  return { id: row.id, name: row.name, description: row.description, visibility: row.visibility, ownerId: row.ownerId, ownerName: row.owner.name, widgets: parseInstances(row.widgets), mine: row.ownerId === user.id, width: widthOf(row.width), background: backgroundOf(row.background) };
}

/** The people and groups an owner's dashboard is shared with. */
export async function sharesOf(id: string) {
  const rows = await db.dashboardShare.findMany({
    where: { dashboardId: id },
    select: { userId: true, groupId: true, user: { select: { id: true, name: true, email: true } } },
  });
  return { users: rows.flatMap((r) => (r.user ? [r.user] : [])), groupIds: rows.flatMap((r) => (r.groupId ? [r.groupId] : [])) };
}
