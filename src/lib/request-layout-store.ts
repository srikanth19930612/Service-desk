// Loading and saving request details page layouts: the organisation's (Setup) and each
// technician's own (while Setup allows it).
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { requestLayoutFor, type RequestLayout } from "@/lib/request-layout";
import { getSetting, saveSetting } from "@/lib/settings";

/**
 * The additional fields a side panel may show as properties: the active ones, or for the
 * portal's panel only those shown in the portal.
 */
export function panelCustomFields(portal = false) {
  return db.customField.findMany({
    where: { isActive: true, ...(portal ? { showInPortal: true } : {}) },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    select: { key: true, label: true },
  });
}

/** The layout this person sees, and whether they may arrange their own. */
export async function requestLayoutOf(userId: string) {
  const [org, me] = await Promise.all([getSetting("requestLayout"), db.user.findUnique({ where: { id: userId }, select: { requestLayout: true } })]);
  return { layout: requestLayoutFor(me?.requestLayout, org), allowPersonal: org.allowPersonal, personal: org.allowPersonal && me?.requestLayout != null };
}

export async function saveOrgRequestLayout(layout: RequestLayout | null, allowPersonal: boolean, actorId: string) {
  await saveSetting("requestLayout", { layout, allowPersonal });
  await audit({ actorId, action: "update", entityType: "Setting.requestLayout", changes: { layout, allowPersonal } });
}

/** A technician's own layout; null goes back to the organisation's. */
export async function saveMyRequestLayout(userId: string, layout: RequestLayout | null) {
  if (layout && !(await getSetting("requestLayout")).allowPersonal) throw new Error("Your organisation sets this page's layout for everyone.");
  await db.user.update({ where: { id: userId }, data: { requestLayout: layout ? (layout as unknown as Prisma.InputJsonValue) : Prisma.DbNull } });
}
