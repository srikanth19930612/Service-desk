// Phase 180: the purchase order list's views, billing views, table settings, columns and custom view columns.
import { describe, expect, it } from "vitest";
import { catalogueOf, PURCHASE_CRITERIA } from "./custom-view-catalogues";
import { chosenColumns, columnsOf } from "./list-columns";
import { orderFor, sortKeyOf } from "./list-table";
import { PURCHASE_STATUSES } from "./purchases/labels";
import { AWAITED_STATUSES, FINISHED_STATUSES, isBillingView, isPurchaseView, itemNames, paidInFull, purchaseBillingIds, PURCHASE_SORTS, PURCHASE_VIEWS, purchaseViewWhere } from "./purchases/list";
import { operatorsFor, parseCriteria } from "./record-criteria";
import { conditionWhere } from "./record-criteria-where";

const clock = { now: new Date("2026-11-14T06:00:00Z"), todayStart: new Date("2026-11-14T00:00:00Z") };

describe("purchase order views", () => {
  it("are the reference's, and every older key still works", () => {
    expect(Object.keys(PURCHASE_VIEWS)).toHaveLength(18);
    for (const old of ["open", "approval", "receiving", "closed", "all"]) expect(isPurchaseView(old)).toBe(true);
    expect(["constructor", "", undefined, "deleted"].some(isPurchaseView)).toBe(false);
    // Phase 192: the trash is the last view; its own scope picks the orders.
    expect(Object.keys(PURCHASE_VIEWS).at(-1)).toBe("trash");
    expect(PURCHASE_VIEWS.trash).toBe("Trashed purchase orders");
    expect(purchaseViewWhere("trash", clock)).toEqual({});
    expect(isBillingView("paymentDone")).toBe(true);
    expect(isBillingView("closed")).toBe(false);
  });

  it("filter by status, the reference's Open being our Draft", () => {
    expect(purchaseViewWhere("open", clock)).toEqual({ status: { notIn: ["RECEIVED", "CLOSED", "CANCELLED"] } });
    expect(purchaseViewWhere("draft", clock)).toEqual({ status: "DRAFT" });
    expect(purchaseViewWhere("approval", clock)).toEqual({ status: "PENDING_APPROVAL" });
    expect(purchaseViewWhere("receiving", clock)).toEqual({ status: { in: ["ORDERED", "PARTLY_RECEIVED"] } });
    expect(purchaseViewWhere("closed", clock)).toEqual({ status: "CLOSED" });
    expect(purchaseViewWhere("cancelled", clock)).toEqual({ status: "CANCELLED" });
    expect(purchaseViewWhere("all", clock)).toEqual({});
    // Every status is either still going or finished.
    expect([...FINISHED_STATUSES].every((s) => PURCHASE_STATUSES.includes(s))).toBe(true);
  });

  it("read the required-by date as the overdue notice does, and the next days in the desk's days", () => {
    const awaited = { status: { in: [...AWAITED_STATUSES] } };
    expect(purchaseViewWhere("overdue", clock)).toEqual({ AND: [awaited, { requiredBy: { lt: clock.now } }] });
    expect(purchaseViewWhere("due7", clock)).toEqual({ AND: [awaited, { requiredBy: { gte: clock.now, lt: new Date("2026-11-21T00:00:00Z") } }] });
    expect(purchaseViewWhere("due30", clock)).toEqual({ AND: [awaited, { requiredBy: { gte: clock.now, lt: new Date("2026-12-14T00:00:00Z") } }] });
  });
});

describe("Invoice received and Payment done", () => {
  // 2 x 100 at 10% tax = 220; no discount, shipping or other taxes.
  const order = (id: string, invoices: number[], payments: number[]) => ({ id, lines: [{ quantity: 2, unitPrice: 100, taxRate: 10 }], invoices: invoices.map((amount) => ({ amount })), payments: payments.map((amount) => ({ amount })) });
  it("call an order paid when its payments cover its total, as its page says", () => {
    expect(paidInFull(order("a", [220], [220]))).toBe(true);
    expect(paidInFull(order("b", [200], [200]))).toBe(false); // 20 still owed on the order's total
    expect(paidInFull(order("c", [], []))).toBe(false);
  });

  it("are never both: invoiced and not yet paid, or paid in full", () => {
    const rows = [order("paid", [220], [220]), order("invoiced", [220], [100]), order("nothing", [], [])];
    expect(purchaseBillingIds("paymentDone", rows)).toEqual(["paid"]);
    expect(purchaseBillingIds("invoiceReceived", rows)).toEqual(["invoiced"]);
  });
});

describe("table settings and columns", () => {
  it("sort by the stored columns in the database, newest first by default", () => {
    expect(sortKeyOf(PURCHASE_SORTS, "requiredBy")).toBe("requiredBy");
    expect(orderFor(PURCHASE_SORTS.requiredBy, "asc")).toEqual([{ requiredBy: { sort: "asc", nulls: "last" } }, { number: "desc" }]);
    // Phase 196: status in the database too; the total and the names are worked out per order (sort.ts).
    expect(orderFor(PURCHASE_SORTS.status, "desc")).toEqual([{ status: "desc" }, { number: "desc" }]);
    expect(sortKeyOf(PURCHASE_SORTS, "total")).toBe("total");
    expect(sortKeyOf(PURCHASE_SORTS, "template")).toBeNull();
  });

  it("start with the reference's six", () => {
    expect(chosenColumns("purchases", null).map((c) => c.label)).toEqual(["Requested by", "Vendor", "Created date", "Required by", "Status", "Total cost"]);
    expect(columnsOf("purchases").map((c) => c.key)).toEqual(expect.arrayContaining(["owner", "costCenter", "glCode", "request", "ordered"]));
  });
});

describe("purchase order custom views", () => {
  it("test the order's own status, its vendor and the people by name", () => {
    expect(catalogueOf("purchases")).toBe(PURCHASE_CRITERIA);
    expect(PURCHASE_CRITERIA.status.kind === "choice" && PURCHASE_CRITERIA.status.options.map((o) => o.label)).toContain("Partly received");
    expect(operatorsFor(PURCHASE_CRITERIA.requestedBy)).not.toContain("isEmpty");
    // Phase 226: the total cost is worked out from the lines, not a stored column.
    expect(PURCHASE_CRITERIA.total).toEqual({ kind: "worked", label: "Total cost", worked: "purchase.total" });
    const raw = { conditions: [{ field: "statusId", operator: "is", value: ["x"] }, { field: "status", operator: "is", value: ["ORDERED"] }] };
    expect(parseCriteria(raw, PURCHASE_CRITERIA, {})).toEqual({ criteria: { match: "all", conditions: [{ field: "status", operator: "is", value: ["ORDERED"] }] }, dropped: 1 });
  });

  it("offer the reference's other columns the order keeps (Phase 225)", () => {
    const labels = Object.values(PURCHASE_CRITERIA).map((f) => f.label);
    expect(labels).toEqual(
      expect.arrayContaining(["PO number", "Currency", "Discount rate", "Shipping cost", "Sales tax rate", "Additional tax rate", "Cost adjustment", "Shipping address", "Billing address", "Terms", "Place", "Signing authority", "Notes"]),
    );
    // Amounts and rates are on every order (0 by default): no empty test. The PO number is whole.
    expect(operatorsFor(PURCHASE_CRITERIA.shippingCost)).toEqual(["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween"]);
    expect(PURCHASE_CRITERIA.number).toMatchObject({ kind: "number", integer: true });
    // The base currency is kept as none: "is empty".
    expect(operatorsFor(PURCHASE_CRITERIA.currency)).toEqual(["is", "isNot", "isEmpty", "isNotEmpty"]);
    const clock = { now: new Date("2026-11-17T06:00:00Z"), zone: "Asia/Kolkata", firstWeekday: 1 };
    expect(conditionWhere({ field: "shippingCost", operator: "between", value: ["50", "10"] }, PURCHASE_CRITERIA, clock)).toEqual({ shippingCost: { gte: 10, lte: 50 } });
    expect(conditionWhere({ field: "discountPercent", operator: "isNot", value: "0" }, PURCHASE_CRITERIA, clock)).toEqual({ NOT: { discountPercent: { equals: 0 } } });
    expect(conditionWhere({ field: "terms", operator: "contains", value: "net 30" }, PURCHASE_CRITERIA, clock)).toEqual({ terms: { contains: "net 30", mode: "insensitive" } });
    expect(conditionWhere({ field: "currency", operator: "is", value: ["EUR"] }, PURCHASE_CRITERIA, clock)).toEqual({ currency: { in: ["EUR"] } });
  });

  it("offer the totals worked out from the lines, as the order's page names them (Phase 226)", () => {
    const worked = Object.values(PURCHASE_CRITERIA).filter((f) => f.kind === "worked");
    expect(worked.map((f) => f.label)).toEqual(["Sub total", "Discount", "Total (net)", "Sales tax", "Additional tax", "Total cost"]);
    // Every order has them (0 without lines): no empty test.
    expect(operatorsFor(PURCHASE_CRITERIA.subTotal)).toEqual(["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween"]);
    expect(parseCriteria({ conditions: [{ field: "total", operator: "between", value: ["1"] }] }, PURCHASE_CRITERIA, {}).dropped).toBe(1);
  });
});

// Phase 266: the reference's item-level cost center and GL code, from the order's lines.
describe("item-level cost center and GL code", () => {
  const vclock = { now: clock.now, zone: "Asia/Kolkata", firstWeekday: 1 };
  const where = (field: string, operator: string, value?: string | string[]) =>
    conditionWhere({ field, operator: operator as "is", value }, PURCHASE_CRITERIA, vclock);

  it("name each line's value once, in line order; a line without one has the order's", () => {
    const lines = [{ costCenter: { name: "IT" }, glCode: null }, { costCenter: null, glCode: { name: "6100" } }, { costCenter: { name: "Facilities" } }, { costCenter: { name: "IT" } }];
    expect(itemNames(lines, "costCenter")).toEqual(["IT", "Facilities"]);
    expect(itemNames(lines, "costCenter", { name: "Ops" })).toEqual(["IT", "Ops", "Facilities"]);
    expect(itemNames(lines, "glCode")).toEqual(["6100"]);
    // An order without lines has no items, whatever its own.
    expect(itemNames([], "costCenter", { name: "Ops" })).toEqual([]);
  });

  it("are List view columns, not offered as sorts (an order may have several)", () => {
    expect(columnsOf("purchases").map((c) => c.key)).toEqual(expect.arrayContaining(["itemCostCenter", "itemGlCode"]));
    expect(Object.keys(PURCHASE_SORTS)).not.toContain("itemCostCenter");
    expect(Object.keys(PURCHASE_SORTS)).not.toContain("itemGlCode");
  });

  it("filter custom views on any line: is, is not (no line has it), empty and not empty", () => {
    expect(operatorsFor(PURCHASE_CRITERIA.itemCostCenterId)).toEqual(["is", "isNot", "isEmpty", "isNotEmpty"]);
    // A line of its own, or a line "Same as the order" on an order that has it.
    const holds = (column: string, f: unknown) => ({ OR: [{ lines: { some: { [column]: f } } }, { AND: [{ [column]: { not: null } }, { [column]: f }, { lines: { some: { [column]: null } } }] }] });
    expect(where("itemCostCenterId", "is", ["cc1", "cc2"])).toEqual(holds("costCenterId", { in: ["cc1", "cc2"] }));
    expect(where("itemCostCenterId", "isNot", ["cc1"])).toEqual({ NOT: holds("costCenterId", { in: ["cc1"] }) });
    expect(where("itemGlCodeId", "isEmpty")).toEqual({ NOT: holds("glCodeId", { not: null }) });
    expect(where("itemGlCodeId", "isNotEmpty")).toEqual(holds("glCodeId", { not: null }));
    // The order's own cost center keeps its column filter.
    expect(where("costCenterId", "is", ["cc1"])).toEqual({ costCenterId: { in: ["cc1"] } });
  });
});