// Phase 226: a purchase order's totals, worked out from its lines, in custom views: through the
// list's own custom view step (customViewState), on real orders.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { customViewState } from "@/lib/custom-view-page";
import { db } from "@/lib/db";
import { orderTotals } from "@/lib/purchases/totals";
import type { Condition } from "@/lib/record-criteria";

const MARK = "@p226.int.test";
const P = "INTP226 ";
let raiser = "";
let nextNumber = 9_880_000;

async function cleanup() {
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: pos.map((p) => p.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  raiser = (await db.user.create({ data: { email: `raiser${MARK}`, name: "P226 Raiser", userType: "TECHNICIAN" } })).id;
  const make = (title: string, data: Partial<Prisma.PurchaseOrderUncheckedCreateInput>, lines: { quantity: number; unitPrice: string; taxRate?: string }[]) =>
    db.purchaseOrder.create({ data: { number: nextNumber++, title: `${P}${title}`, requestedById: raiser, ...data, lines: { create: lines.map((l) => ({ description: "Item", ...l })) } } });
  await make("cheap", {}, [{ quantity: 1, unitPrice: "100" }]);
  // 2 x 250 with 10% line tax = 550; 10% discount = 55, net 495; 18% sales tax 89.10; 2% additional 9.90; shipping 20: 614.
  await make("taxed", { discountPercent: "10", salesTaxPercent: "18", additionalTaxPercent: "2", shippingCost: "20" }, [{ quantity: 2, unitPrice: "250", taxRate: "10" }]);
  await make("empty", { shippingCost: "30" }, []);
  await make("adjusted", { costAdjustment: "-100" }, [{ quantity: 1, unitPrice: "1000" }]);
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The orders a custom view keeps, applied from the address as the list applies it. */
async function view(conditions: Condition[], match: "all" | "any" = "all") {
  const cvs = await customViewState("purchases", raiser, { cv: JSON.stringify({ match, conditions }) });
  const rows = await db.purchaseOrder.findMany({ where: { AND: [{ title: { startsWith: P } }, cvs.where as Prisma.PurchaseOrderWhereInput] }, select: { title: true } });
  return rows.map((r) => r.title.slice(P.length)).sort();
}

describe("a purchase order's totals in custom views", () => {
  it("are the order page's totals", async () => {
    const taxed = await db.purchaseOrder.findFirstOrThrow({ where: { title: `${P}taxed` }, include: { lines: true } });
    expect(orderTotals(taxed.lines, taxed)).toMatchObject({ subTotal: 550, discount: 55, net: 495, salesTax: 89.1, additionalTax: 9.9, total: 614 });
  });

  it("filter on the total cost, compared and in a range", async () => {
    expect(await view([{ field: "total", operator: "gt", value: "600" }])).toEqual(["adjusted", "taxed"]);
    expect(await view([{ field: "total", operator: "lte", value: "100" }])).toEqual(["cheap", "empty"]);
    expect(await view([{ field: "total", operator: "notBetween", value: ["650", "50"] }])).toEqual(["adjusted", "empty"]);
    expect(await view([{ field: "total", operator: "is", value: "614.00" }])).toEqual(["taxed"]);
  });

  it("filter on the sub total, discount, net and taxes", async () => {
    expect(await view([{ field: "subTotal", operator: "between", value: ["500", "600"] }])).toEqual(["taxed"]);
    expect(await view([{ field: "discount", operator: "is", value: "55" }])).toEqual(["taxed"]);
    expect(await view([{ field: "net", operator: "gte", value: "495" }])).toEqual(["adjusted", "taxed"]);
    expect(await view([{ field: "salesTax", operator: "gt", value: "0" }])).toEqual(["taxed"]);
    expect(await view([{ field: "additionalTax", operator: "isNot", value: "0" }])).toEqual(["taxed"]);
  });

  it("join worked-out conditions with stored ones, all or any", async () => {
    expect(await view([{ field: "total", operator: "gt", value: "50" }, { field: "shippingCost", operator: "gt", value: "0" }])).toEqual(["taxed"]);
    expect(await view([{ field: "total", operator: "lt", value: "50" }, { field: "costAdjustment", operator: "lt", value: "0" }], "any")).toEqual(["adjusted", "empty"]);
  });

  it("leave out a condition that is not a number", async () => {
    const cvs = await customViewState("purchases", raiser, { cv: JSON.stringify({ conditions: [{ field: "total", operator: "gt", value: "lots" }] }) });
    expect(cvs.dropped).toBe(1);
  });
});
