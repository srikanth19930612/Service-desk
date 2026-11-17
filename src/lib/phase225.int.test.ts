// Phase 225: the purchase order's other stored columns in custom views, on real orders: its number,
// the rates and amounts of its totals, the currency and the delivery and terms text.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { PURCHASE_CRITERIA } from "@/lib/custom-view-catalogues";
import { builderFields } from "@/lib/custom-view-fields";
import { db } from "@/lib/db";
import { parseCriteria, type Condition } from "@/lib/record-criteria";
import { criteriaWhere } from "@/lib/record-criteria-where";

const MARK = "@p225.int.test";
const P = "INTP225 ";
const clock = { now: new Date(), zone: "Asia/Kolkata", firstWeekday: 1 };
let nextNumber = 9_870_000;
const numbers: Record<string, number> = {};

async function cleanup() {
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: pos.map((p) => p.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.currency.deleteMany({ where: { code: "XPT" } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const raiser = (await db.user.create({ data: { email: `raiser${MARK}`, name: "P225 Raiser", userType: "TECHNICIAN" } })).id;
  // A listed currency the builder offers ("XPT" is ISO's platinum: never a real order's).
  await db.currency.create({ data: { code: "XPT", name: "Platinum", symbol: "XPT", exchangeRate: "0.001" } });
  const make = async (title: string, data: Partial<Prisma.PurchaseOrderUncheckedCreateInput>) => {
    const po = await db.purchaseOrder.create({ data: { number: nextNumber++, title: `${P}${title}`, requestedById: raiser, ...data } });
    numbers[title] = po.number;
  };
  await make("plain", {});
  await make("shipped", { shippingCost: "25.50", discountPercent: "5", terms: "Net 30 days", place: "Pune" });
  await make("taxed", { salesTaxPercent: "18", additionalTaxPercent: "2.5", costAdjustment: "-40", currency: "XPT", billingAddress: "1 Main Road, Pune", signingAuthority: "Finance head" });
  await make("noted", { shippingCost: "300", notes: "Deliver to the back gate", shippingAddress: "Warehouse 4" });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

async function kept(conditions: Condition[], match: "all" | "any" = "all") {
  const { criteria, dropped } = parseCriteria({ match, conditions }, PURCHASE_CRITERIA, {});
  const where = criteriaWhere(criteria, PURCHASE_CRITERIA, clock, {}) as Prisma.PurchaseOrderWhereInput;
  const rows = await db.purchaseOrder.findMany({ where: { AND: [{ title: { startsWith: P } }, where] }, select: { title: true } });
  return { names: rows.map((r) => r.title.slice(P.length)).sort(), dropped };
}

describe("the purchase order's other columns in custom views", () => {
  it("compare the amounts and rates, which every order holds", async () => {
    expect((await kept([{ field: "shippingCost", operator: "gt", value: "25" }])).names).toEqual(["noted", "shipped"]);
    expect((await kept([{ field: "shippingCost", operator: "between", value: ["100", "0.01"] }])).names).toEqual(["shipped"]);
    expect((await kept([{ field: "shippingCost", operator: "is", value: "0" }])).names).toEqual(["plain", "taxed"]);
    expect((await kept([{ field: "discountPercent", operator: "isNot", value: "0" }])).names).toEqual(["shipped"]);
    expect((await kept([{ field: "salesTaxPercent", operator: "gte", value: "18" }, { field: "additionalTaxPercent", operator: "lt", value: "3" }])).names).toEqual(["taxed"]);
    expect((await kept([{ field: "costAdjustment", operator: "lt", value: "0" }])).names).toEqual(["taxed"]);
  });

  it("compare the PO number as a whole number", async () => {
    expect((await kept([{ field: "number", operator: "gte", value: String(numbers.taxed) }])).names).toEqual(["noted", "taxed"]);
    expect((await kept([{ field: "number", operator: "gt", value: "1.5" }])).dropped).toBe(1);
  });

  it("pick the currency, the base one being empty", async () => {
    expect((await kept([{ field: "currency", operator: "is", value: ["XPT"] }])).names).toEqual(["taxed"]);
    expect((await kept([{ field: "currency", operator: "isEmpty" }])).names).toEqual(["noted", "plain", "shipped"]);
    const fields = await builderFields("purchases");
    expect(fields.find((f) => f.key === "currency")?.options).toEqual(expect.arrayContaining([{ value: "XPT", label: "XPT · Platinum" }]));
  });

  it("match the delivery and terms text in any case", async () => {
    expect((await kept([{ field: "terms", operator: "contains", value: "NET 30" }])).names).toEqual(["shipped"]);
    expect((await kept([{ field: "place", operator: "is", value: "pune" }])).names).toEqual(["shipped"]);
    expect((await kept([{ field: "billingAddress", operator: "contains", value: "main road" }])).names).toEqual(["taxed"]);
    expect((await kept([{ field: "shippingAddress", operator: "startsWith", value: "ware" }])).names).toEqual(["noted"]);
    expect((await kept([{ field: "signingAuthority", operator: "isNotEmpty" }])).names).toEqual(["taxed"]);
    expect((await kept([{ field: "notes", operator: "contains", value: "back gate" }])).names).toEqual(["noted"]);
    expect((await kept([{ field: "terms", operator: "isEmpty" }])).names).toEqual(["noted", "plain", "taxed"]);
  });
});
