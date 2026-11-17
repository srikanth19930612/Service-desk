// Phase 195: what the purchase order list shows, read from its address: the view (or custom view),
// the search, the sort and who may see what. The list page and its Data Export (CSV) both read it,
// so "All data from the current view" is the list as the person sees it. Phase 196: the sorts
// worked out per order (computedSortIds). Server only.
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { customViewState } from "@/lib/custom-view-page";
import { db } from "@/lib/db";
import { orderFor, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { dayIn } from "@/lib/projects/summary";
import { isBillingView, isPurchaseView, PURCHASE_SORTS, purchaseBillingIds, purchaseViewOrder, purchaseViewWhere, type PurchaseView } from "@/lib/purchases/list";
import { purchaseTrashWhereFor, purchaseWhereFor } from "@/lib/purchases/service";
import { isComputedSort, SORT_CANDIDATES, sortedPurchaseIds, type ComputedSort, type SortRow } from "@/lib/purchases/sort";
import { trailingRecordNumber } from "@/lib/record-number";
import { fieldOf, fieldSorts, type ListFieldDef } from "@/lib/list-fields";
import { fieldSortIds, listFieldDefs } from "@/lib/list-fields-store";

/** Orders a billing view looks through at most (each one's total is worked out from its lines). */
const BILLING_CANDIDATES = 5000;
const LINES = { select: { quantity: true, unitPrice: true, taxRate: true } } as const;

type Params = Record<string, string | string[] | undefined>;

/**
 * The list's query for this person and address, or null when they may not see purchase orders.
 * `zone` is the viewer's (the next-days views count whole days there); the page and the export pass it.
 */
export async function purchaseListQuery(user: CurrentUser, sp: Params, { now = new Date(), zone }: { now?: Date; zone: string }) {
  const scope = purchaseWhereFor(user, "view");
  if (!scope) return null;
  // A custom view (saved, or applied without saving) is the view: every order the person may see, filtered by its conditions.
  const cvs = await customViewState("purchases", user.id, sp);
  const custom = cvs.active;
  // Phase 192: Delete, and the trash with Restore and Delete for good, go by the delete scope.
  const trashScope = purchaseTrashWhereFor(user);
  const canDelete = Boolean(trashScope);
  const asked: PurchaseView = isPurchaseView(sp.view) ? sp.view : "open";
  const view: PurchaseView = custom ? "all" : asked === "trash" && !canDelete ? "open" : asked;
  const trash = view === "trash";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  // Phase 215: the order's additional fields are sort columns too.
  const fieldDefs = await listFieldDefs("purchases");
  const sorts = { ...PURCHASE_SORTS, ...fieldSorts(fieldDefs) };
  const sort: string | null = sortKeyOf(sorts, sp.sort);
  const own = sortKeyOf(PURCHASE_SORTS, sort);
  const field = sort ? fieldOf(fieldDefs, sort) : undefined;
  const dir = sortDirOf(sp.dir) ?? "desc";
  const todayStart = new Date(`${dayIn(now, zone)}T00:00:00Z`);

  const num = trailingRecordNumber(q);
  const search: Prisma.PurchaseOrderWhereInput = q
    ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { vendor: { name: { contains: q, mode: "insensitive" } } }, ...(num ? [{ number: num }] : [])] }
    : {};
  const viewWhere = custom ? (cvs.where as Prisma.PurchaseOrderWhereInput) : purchaseViewWhere(view, { now, todayStart });
  // The trash shows the trashed orders within the delete scope; every other view leaves them out.
  const rowScope = trash && trashScope ? trashScope : scope;
  let where: Prisma.PurchaseOrderWhereInput = { AND: [rowScope, viewWhere, search] };
  // Invoice received and Payment done go by each order's totals, invoices and payments, as its page reads them.
  if (!custom && isBillingView(view)) {
    const candidates = await db.purchaseOrder.findMany({
      where,
      take: BILLING_CANDIDATES,
      select: {
        id: true,
        discountPercent: true,
        shippingCost: true,
        taxShipping: true,
        salesTaxPercent: true,
        additionalTaxPercent: true,
        costAdjustment: true,
        lines: LINES,
        invoices: { select: { amount: true } },
        payments: { select: { amount: true } },
      },
    });
    where = { AND: [scope, search, { id: { in: purchaseBillingIds(view, candidates) } }] };
  }
  // Phase 196: vendor, owner, requester, cost center, GL code and total cost are sorted per order
  // (computedSortIds); every other column by the database.
  const computed = own && isComputedSort(own) ? { key: own, dir } : null;
  // The trash lists the latest deleted first, unless a column is picked.
  const orderBy = (own && !computed ? orderFor(PURCHASE_SORTS[own], dir) : trash ? [{ deletedAt: "desc" }, { id: "desc" }] : purchaseViewOrder()) as Prisma.PurchaseOrderOrderByWithRelationInput[];
  return { scope, trashScope, canDelete, cvs, custom, view, trash, q, sort, sorts, fieldDefs, field, dir, where, orderBy, rowScope, computed };
}

/**
 * The ids of the orders `where` picks in a sort worked out per order (Phase 196) or by an additional
 * field (Phase 215), or null when the database sorts the list.
 */
export async function listSortIds(list: { field?: ListFieldDef; computed: { key: ComputedSort; dir: "asc" | "desc" } | null; dir: "asc" | "desc" }, where: Prisma.PurchaseOrderWhereInput): Promise<string[] | null> {
  if (list.field) return fieldSortIds("purchases", where, list.field, list.dir);
  return list.computed ? computedSortIds(where, list.computed) : null;
}

const NAME = { select: { name: true } } as const;

/**
 * Phase 196: the ids of the orders `where` picks, in a computed sort (sort.ts): it looks through
 * the newest SORT_CANDIDATES of them, reading only what the sort needs.
 */
export async function computedSortIds(where: Prisma.PurchaseOrderWhereInput, computed: { key: ComputedSort; dir: "asc" | "desc" }) {
  const select: Prisma.PurchaseOrderSelect =
    computed.key === "total"
      ? { id: true, number: true, discountPercent: true, shippingCost: true, taxShipping: true, salesTaxPercent: true, additionalTaxPercent: true, costAdjustment: true, lines: LINES }
      : { id: true, number: true, [computed.key]: NAME };
  const rows = await db.purchaseOrder.findMany({ where, orderBy: purchaseViewOrder(), take: SORT_CANDIDATES, select });
  return sortedPurchaseIds(computed.key, computed.dir, rows as unknown as SortRow[]);
}

/** Rows read by id, put back in the order of `ids` (a computed sort's page). */
export function inIdOrder<T extends { id: string }>(ids: string[], rows: T[]): T[] {
  const at = new Map(ids.map((id, i) => [id, i]));
  return [...rows].sort((a, b) => (at.get(a.id) ?? 0) - (at.get(b.id) ?? 0));
}
