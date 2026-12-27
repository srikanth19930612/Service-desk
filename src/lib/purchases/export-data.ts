// Phase 195: the purchase order list's Data Export (CSV), read for one person: which orders go in for
// the reference's three choices, always within what the person may see. Server only; the route
// (src/app/(console)/purchases/export/route.ts) sends the file.
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { EXPORT_LIMIT, exportIds, isExportChoice, purchaseCsv, purchaseExportRow } from "@/lib/purchases/export";
import { purchaseViewOrder } from "@/lib/purchases/list";
import { inIdOrder, listSortIds, purchaseListQuery } from "@/lib/purchases/list-query";
import { orderTotal } from "@/lib/purchases/service";
import { recordFieldDefs } from "@/lib/record-fields";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";

const INCLUDE = {
  vendor: { select: { name: true } },
  requestedBy: { select: { name: true } },
  owner: { select: { name: true } },
  approvedBy: { select: { name: true } },
  costCenter: { select: { name: true } },
  glCode: { select: { name: true } },
  site: { select: { name: true } },
  request: { select: { number: true, kind: true } },
  // Phase 266: with the item-level cost center and GL code.
  lines: { select: { quantity: true, unitPrice: true, taxRate: true, costCenter: { select: { name: true } }, glCode: { select: { name: true } } }, orderBy: { sortOrder: "asc" } },
} satisfies Prisma.PurchaseOrderInclude;

/**
 * The CSV for `params` (the list's address plus `data`: "all", "view" or "selected") and the ticked
 * `ids`, or null when the person may not see purchase orders. "all" is every order they may see
 * (never the trash), newest first; "view" is the list as the address shows it, in its order; "selected"
 * is the ticked rows among those the view's scope lets them see (another's order, or a trashed one
 * outside the trash, is not written). At most 10,000 orders.
 */
export async function purchaseExportCsv(user: CurrentUser, params: Record<string, string>, ids: string[], { now = new Date(), zone }: { now?: Date; zone: string }) {
  const list = await purchaseListQuery(user, params, { now, zone });
  if (!list) return null;
  const data = isExportChoice(params.data) ? params.data : "view";
  const where: Prisma.PurchaseOrderWhereInput =
    data === "all" ? list.scope : data === "selected" ? { AND: [list.rowScope, { id: { in: exportIds(ids) } }] } : list.where;
  const orderBy = data === "all" ? (purchaseViewOrder() as Prisma.PurchaseOrderOrderByWithRelationInput[]) : list.orderBy;
  // Phase 196: the view or the ticked rows in a sort worked out per order (vendor, total cost ...) keep that order.
  // Phase 215: and a sort by an additional field.
  const sortedIds = data !== "all" ? ((await listSortIds(list, where))?.slice(0, EXPORT_LIMIT) ?? null) : null;
  const [rows, settings, requestSettings, defs] = await Promise.all([
    sortedIds
      ? db.purchaseOrder.findMany({ where: { id: { in: sortedIds } }, include: INCLUDE }).then((found) => inIdOrder(sortedIds, found))
      : db.purchaseOrder.findMany({ where, orderBy, take: EXPORT_LIMIT, include: INCLUDE }),
    getSetting("operations"),
    getSetting("requests"),
    recordFieldDefs("PURCHASE"),
  ]);
  const ctx = { prefix: settings.purchasePrefix, currency: settings.currency, defs, zone };
  return purchaseCsv(
    rows.map((p) => purchaseExportRow(p, orderTotal(p.lines, p), p.request ? formatRef(p.request, requestSettings) : null, ctx)),
    ctx,
  );
}
