// Phase 505: the purchase orders waiting for one person's decision, for My pending approvals, its
// count and Home. The same rule as the order's own page: the person may approve purchases where the
// order is, it is not their own, the current step names them (or nobody in particular), and the total
// is within their limit.
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { mayApproveAmount, orderTotal, purchaseWhereFor } from "./service";

export type PendingPurchase = { id: string; number: number; title: string; step: string; total: number; currency: string; requestedBy: string; createdAt: Date };

/** The most orders looked through; the oldest first, so none is passed over for good. */
const MOST = 500;

export async function pendingPurchases(userId: string): Promise<PendingPurchase[]> {
  const waiting = { status: "PENDING_APPROVAL", deletedAt: null, requestedById: { not: userId } } as const;
  // Asked on every page for the menu's count: most desks have nothing here, and then this is all.
  if (!(await db.purchaseOrder.findFirst({ where: waiting, select: { id: true } }))) return [];
  const user = await loadUserContext(userId);
  if (user?.userType !== "TECHNICIAN") return [];
  const scope = purchaseWhereFor(user, "approve");
  if (!scope) return [];
  const orders = await db.purchaseOrder.findMany({
    where: { AND: [waiting, scope, { approvals: { some: { status: "PENDING", OR: [{ approverIds: { isEmpty: true } }, { approverIds: { has: userId } }] } } }] },
    orderBy: { createdAt: "asc" },
    take: MOST,
    include: { lines: true, requestedBy: { select: { name: true } }, approvals: { where: { status: "PENDING" }, orderBy: { sortOrder: "asc" }, take: 1 } },
  });
  const { currency: base } = await getSetting("operations");
  const mine: PendingPurchase[] = [];
  for (const po of orders) {
    const step = po.approvals[0];
    // A later step may name the person while an earlier one still waits on others.
    if (!step || (step.approverIds.length && !step.approverIds.includes(userId))) continue;
    const total = orderTotal(po.lines, po);
    if (!(await mayApproveAmount(db, userId, { total, currency: po.currency }))) continue;
    mine.push({ id: po.id, number: po.number, title: po.title, step: step.levelName, total, currency: po.currency ?? base, requestedBy: po.requestedBy.name, createdAt: po.createdAt });
  }
  return mine;
}