// The purchase order list's views and sortable columns (the reference's views, Phase 180). Pure.
// The reference's "Open" is an order not yet sent for approval: our Draft. Invoice received and
// Payment done read the order's billing as its page does (totals.ts): paid in full when the
// payments cover the order's total; those two views are worked out per order (see
// purchaseBillingIds), the others are plain filters.
import type { Prisma } from "@/generated/prisma/client";
import type { SortColumn } from "@/lib/list-table";
import type { PurchaseStatusKey } from "./labels";
import { orderTotals, paymentState, type LineAmounts, type OrderAmounts } from "./totals";

/** Still expected from the vendor: the statuses the overdue notice watches (notices.ts, sendOverdueNotices). */
export const AWAITED_STATUSES = ["APPROVED", "ORDERED", "PARTLY_RECEIVED"] as const satisfies readonly PurchaseStatusKey[];
/** Finished orders: nothing more will happen to them. */
export const FINISHED_STATUSES = ["RECEIVED", "CLOSED", "CANCELLED"] as const satisfies readonly PurchaseStatusKey[];
/** Statuses that take invoices and payments (billing.ts). */
export const BILLABLE_STATUSES = ["ORDERED", "PARTLY_RECEIVED", "RECEIVED", "CLOSED"] as const satisfies readonly PurchaseStatusKey[];

/**
 * The views, in the order the selector lists them. open (still going: the default), approval,
 * receiving, closed and all are older than Phase 180; closed was every finished order and is now
 * the Closed status alone, as the reference has it.
 */
export const PURCHASE_VIEWS = {
  open: "Open purchase orders",
  draft: "Draft purchase orders",
  approval: "Approval pending purchase orders",
  approved: "Approved purchase orders",
  rejected: "Rejected purchase orders",
  ordered: "Ordered purchase orders",
  receiving: "Purchase orders to receive",
  partlyReceived: "Partially received purchase orders",
  received: "Received purchase orders",
  invoiceReceived: "Invoice received purchase orders",
  paymentDone: "Payment done purchase orders",
  overdue: "Overdue purchase orders",
  due7: "Due in the next 7 days",
  due30: "Due in the next 30 days",
  closed: "Closed purchase orders",
  cancelled: "Cancelled purchase orders",
  all: "All purchase orders",
  // Phase 192: the reference's Trashed Purchase Orders, for people who may delete orders.
  trash: "Trashed purchase orders",
} as const;
export type PurchaseView = keyof typeof PURCHASE_VIEWS;
export const isPurchaseView = (v: unknown): v is PurchaseView => typeof v === "string" && Object.hasOwn(PURCHASE_VIEWS, v);
/** Views worked out from each order's invoices and payments. */
export type BillingView = Extract<PurchaseView, "invoiceReceived" | "paymentDone">;
export const isBillingView = (v: PurchaseView): v is BillingView => v === "invoiceReceived" || v === "paymentDone";

const DAY = 86_400_000;
const status = (s: PurchaseStatusKey): Prisma.PurchaseOrderWhereInput => ({ status: s });
const statuses = (s: readonly PurchaseStatusKey[]): Prisma.PurchaseOrderWhereInput => ({ status: { in: [...s] } });

/**
 * The filter for a view. `now` is the moment (overdue: the required-by date has passed, as the
 * overdue notice reads it); `todayStart` is the start of the desk's today, as a schedule day at
 * UTC midnight, for the next 7 or 30 days. The billing views give their candidates here and are
 * narrowed by purchaseBillingIds.
 */
export function purchaseViewWhere(view: PurchaseView, clock: { now: Date; todayStart: Date }): Prisma.PurchaseOrderWhereInput {
  const dueWithin = (days: number): Prisma.PurchaseOrderWhereInput => ({ AND: [statuses(AWAITED_STATUSES), { requiredBy: { gte: clock.now, lt: new Date(clock.todayStart.getTime() + days * DAY) } }] });
  switch (view) {
    case "open":
      return { status: { notIn: [...FINISHED_STATUSES] } };
    case "draft":
      return status("DRAFT");
    case "approval":
      return status("PENDING_APPROVAL");
    case "approved":
      return status("APPROVED");
    case "rejected":
      return status("REJECTED");
    case "ordered":
      return status("ORDERED");
    case "receiving":
      return statuses(["ORDERED", "PARTLY_RECEIVED"]);
    case "partlyReceived":
      return status("PARTLY_RECEIVED");
    case "received":
      return status("RECEIVED");
    case "invoiceReceived":
      return { AND: [statuses(BILLABLE_STATUSES), { invoices: { some: {} } }] };
    case "paymentDone":
      return { AND: [statuses(BILLABLE_STATUSES), { payments: { some: {} } }] };
    case "overdue":
      return { AND: [statuses(AWAITED_STATUSES), { requiredBy: { lt: clock.now } }] };
    case "due7":
      return dueWithin(7);
    case "due30":
      return dueWithin(30);
    case "closed":
      return status("CLOSED");
    case "cancelled":
      return status("CANCELLED");
    case "all":
      return {};
    // The trash's own scope (purchaseTrashWhereFor) picks its orders.
    case "trash":
      return {};
  }
}

/** An amount as totals.ts takes it (a number, a decimal or its text). */
type Num = Parameters<typeof paymentState>[1][number]["amount"];
export type BillingRow = OrderAmounts & { id: string; lines: LineAmounts[]; invoices: { amount: Num }[]; payments: { amount: Num }[] };

/** Paid in full: payments recorded and nothing still owed against the order's total (as its page says). */
export function paidInFull(o: BillingRow) {
  const state = paymentState(orderTotals(o.lines, o).total, o.invoices, o.payments);
  return state.paid > 0 && state.owed === 0;
}

/** Which candidate orders a billing view keeps: Payment done the ones paid in full, Invoice received the invoiced rest. */
export function purchaseBillingIds(view: BillingView, rows: BillingRow[]) {
  return rows.filter((o) => (view === "paymentDone" ? paidInFull(o) : o.invoices.length > 0 && !paidInFull(o))).map((o) => o.id);
}

/**
 * Phase 266: the reference's item-level cost center or GL code of an order: those of its lines, each
 * once, in line order. A line left "Same as the order" (none of its own) has the order's own, `fallback`.
 * An order without lines has none.
 */
export function itemNames(
  lines: readonly { costCenter?: { name: string } | null; glCode?: { name: string } | null }[],
  key: "costCenter" | "glCode",
  fallback?: { name: string } | null,
): string[] {
  return [...new Set(lines.map((l) => (l[key] ?? fallback)?.name).filter((n): n is string => Boolean(n)))];
}

/** The order before anyone picks a column: newest first, as the list always was. */
export const purchaseViewOrder = (): Prisma.PurchaseOrderOrderByWithRelationInput[] => [{ createdAt: "desc" }, { id: "desc" }];

/**
 * Columns the list can be sorted by (Table settings). Status goes by its place in the order's life
 * (draft to cancelled), as the status list is declared. Phase 196: the reference's Vendor, Owner,
 * Requested by and Total cost, and the order's Cost center and GL code, are worked out per order
 * (sort.ts, COMPUTED_SORTS); their `field` is only their key.
 */
export const PURCHASE_SORTS = {
  number: { label: "PO #", field: "number" },
  title: { label: "Name", field: "title" },
  status: { label: "Status", field: "status" },
  vendor: { label: "Vendor", field: "vendor" },
  requestedBy: { label: "Requested by", field: "requestedBy" },
  owner: { label: "Owner", field: "owner" },
  total: { label: "Total cost", field: "total" },
  costCenter: { label: "Cost center", field: "costCenter" },
  glCode: { label: "GL code", field: "glCode" },
  created: { label: "Created date", field: "createdAt" },
  requiredBy: { label: "Required by", field: "requiredBy", nullable: true },
  expected: { label: "Expected date", field: "expectedAt", nullable: true },
  ordered: { label: "Ordered date", field: "orderedAt", nullable: true },
  closed: { label: "Closed date", field: "closedAt", nullable: true },
  updated: { label: "Updated date", field: "updatedAt" },
} satisfies Record<string, SortColumn>;
