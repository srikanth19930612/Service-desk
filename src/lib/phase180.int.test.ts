// Phase 180: the purchase order list's views (the billing ones included) and custom views, on real orders.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { customViewState } from "@/lib/custom-view-page";
import { customKindsOf } from "@/lib/custom-view-fields";
import { listCustomViews, saveCustomView } from "@/lib/custom-views";
import { db } from "@/lib/db";
import { listColumnsFor, saveListColumns } from "@/lib/list-columns-store";
import { addInvoice, addPayment } from "@/lib/purchases/billing";
import { isBillingView, purchaseBillingIds, purchaseViewWhere, type PurchaseView } from "@/lib/purchases/list";

const MARK = "@p180.int.test";
const P = "INTP180 ";
const FIELD = "intp180_budget";
const DAY = 86_400_000;
let raiser = "";
let other = "";
let vendorId = "";
let nextNumber = 9_800_000;
const ids: Record<string, string> = {};
const now = new Date();
const todayStart = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
const clock = { now, todayStart };

async function cleanup() {
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: pos.map((p) => p.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pos.map((p) => p.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { key: FIELD } });
  const people = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: people.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const titlesIn = async (where: Prisma.PurchaseOrderWhereInput) =>
  (await db.purchaseOrder.findMany({ where: { AND: [{ title: { startsWith: P } }, where] }, orderBy: { title: "asc" }, select: { title: true } })).map((p) => p.title.slice(P.length));

/** A view as the list page reads it, the billing ones narrowed order by order. */
async function view(v: PurchaseView) {
  const where = purchaseViewWhere(v, clock);
  if (!isBillingView(v)) return titlesIn(where);
  const candidates = await db.purchaseOrder.findMany({
    where: { AND: [{ title: { startsWith: P } }, where] },
    select: { id: true, discountPercent: true, shippingCost: true, taxShipping: true, salesTaxPercent: true, additionalTaxPercent: true, costAdjustment: true, lines: { select: { quantity: true, unitPrice: true, taxRate: true } }, invoices: { select: { amount: true } }, payments: { select: { amount: true } } },
  });
  return titlesIn({ id: { in: purchaseBillingIds(v, candidates) } });
}

beforeAll(async () => {
  await cleanup();
  raiser = (await db.user.create({ data: { email: `raiser${MARK}`, name: "P180 Raiser", userType: "TECHNICIAN" } })).id;
  other = (await db.user.create({ data: { email: `other${MARK}`, name: "P180 Other", userType: "TECHNICIAN" } })).id;
  vendorId = (await db.vendor.create({ data: { name: `${P}Laptops Ltd` } })).id;
  await db.recordField.create({ data: { module: "PURCHASE", key: FIELD, label: "INTP180 Budget line", type: "TEXT" } });
  const make = async (title: string, data: Partial<Prisma.PurchaseOrderUncheckedCreateInput>) => {
    const po = await db.purchaseOrder.create({
      data: { number: nextNumber++, title: `${P}${title}`, requestedById: raiser, vendorId, lines: { create: { description: "Laptop", quantity: 2, unitPrice: 500 } }, ...data },
    });
    ids[title] = po.id;
  };
  await make("Draft desks", { status: "DRAFT" });
  await make("Waiting chairs", { status: "PENDING_APPROVAL", requiredBy: new Date(todayStart.getTime() + 3 * DAY) });
  await make("Late laptops", { status: "ORDERED", requiredBy: new Date(todayStart.getTime() - 2 * DAY), customFields: { [FIELD]: "IT refresh" } });
  await make("Soon monitors", { status: "APPROVED", requiredBy: new Date(todayStart.getTime() + 5 * DAY), ownerId: other });
  await make("Later docks", { status: "PARTLY_RECEIVED", requiredBy: new Date(todayStart.getTime() + 20 * DAY) });
  await make("Paid phones", { status: "RECEIVED" });
  await make("Invoiced cables", { status: "CLOSED" });
  await make("Dropped mice", { status: "CANCELLED" });
  // Paid in full (the order's 1000), and invoiced but only half paid.
  await addInvoice(ids["Paid phones"], { number: "INV-180-1", invoiceDate: "2026-11-01", amount: 1000 }, { id: raiser, name: "P180 Raiser" });
  await addPayment(ids["Paid phones"], { paidAt: "2026-11-02", amount: 1000 }, { id: raiser, name: "P180 Raiser" });
  await addInvoice(ids["Invoiced cables"], { number: "INV-180-2", invoiceDate: "2026-11-01", amount: 1000 }, { id: raiser, name: "P180 Raiser" });
  await addPayment(ids["Invoiced cables"], { paidAt: "2026-11-02", amount: 500 }, { id: raiser, name: "P180 Raiser" });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("purchase order views on real orders", () => {
  it("go by status, the old Open being everything still going", async () => {
    expect(await view("open")).toEqual(["Draft desks", "Late laptops", "Later docks", "Soon monitors", "Waiting chairs"]);
    expect(await view("draft")).toEqual(["Draft desks"]);
    expect(await view("approval")).toEqual(["Waiting chairs"]);
    expect(await view("receiving")).toEqual(["Late laptops", "Later docks"]);
    expect(await view("received")).toEqual(["Paid phones"]);
    expect(await view("closed")).toEqual(["Invoiced cables"]);
    expect(await view("cancelled")).toEqual(["Dropped mice"]);
    expect(await view("all")).toHaveLength(8);
  });

  it("read the required-by date of orders still to come", async () => {
    expect(await view("overdue")).toEqual(["Late laptops"]);
    // A pending order is not yet expected from the vendor, so it is not in the next days.
    expect(await view("due7")).toEqual(["Soon monitors"]);
    expect(await view("due30")).toEqual(["Later docks", "Soon monitors"]);
  });

  it("split billing: paid in full against the order's total, or invoiced and not yet paid", async () => {
    expect(await view("paymentDone")).toEqual(["Paid phones"]);
    expect(await view("invoiceReceived")).toEqual(["Invoiced cables"]);
  });
});

describe("purchase order custom views", () => {
  const state = async (criteria: unknown) => {
    const s = await customViewState("purchases", other, { cv: JSON.stringify(criteria) });
    return titlesIn(s.where as Prisma.PurchaseOrderWhereInput);
  };

  it("filter by status, vendor, the people by name, dates and an additional field", async () => {
    expect(await state({ conditions: [{ field: "status", operator: "is", value: ["ORDERED", "APPROVED"] }] })).toEqual(["Late laptops", "Soon monitors"]);
    expect(await state({ conditions: [{ field: "vendorId", operator: "is", value: [vendorId] }, { field: "owner", operator: "contains", value: "p180 other" }] })).toEqual(["Soon monitors"]);
    expect(await state({ conditions: [{ field: "requestedBy", operator: "is", value: "P180 Raiser" }, { field: "requiredBy", operator: "isEmpty" }] })).toEqual(["Draft desks", "Dropped mice", "Invoiced cables", "Paid phones"]);
    expect(await state({ conditions: [{ field: `cf.${FIELD}`, operator: "is", value: "IT refresh" }] })).toEqual(["Late laptops"]);
  });

  it("read the purchase module's own additional fields, and are kept to the purchase list", async () => {
    expect((await customKindsOf("purchases"))[FIELD]).toBe("text");
    expect((await customKindsOf("projects"))[FIELD]).toBeUndefined();
    const v = await saveCustomView({ userId: raiser, module: "purchases", name: "INTP180 Ordered", criteria: { match: "all", conditions: [{ field: "status", operator: "is", value: ["ORDERED"] }] }, isPublic: true });
    expect((await listCustomViews(other, "purchases")).some((x) => x.id === v.id)).toBe(true);
    expect((await listCustomViews(other, "projects")).some((x) => x.id === v.id)).toBe(false);
    const { fields } = await customViewState("purchases", other, {});
    expect(fields.find((f) => f.key === "vendorId")?.options?.some((o) => o.label === `${P}Laptops Ltd`)).toBe(true);
  });
});

describe("the purchase List view's columns", () => {
  it("are kept per person", async () => {
    expect((await listColumnsFor(other, "purchases")).map((c) => c.key)).toEqual(["requestedBy", "vendor", "created", "requiredBy", "status", "total"]);
    await saveListColumns(other, "purchases", ["total", "owner", "nope"]);
    expect((await listColumnsFor(other, "purchases")).map((c) => c.key)).toEqual(["total", "owner"]);
    await saveListColumns(other, "purchases", null);
  });
});
