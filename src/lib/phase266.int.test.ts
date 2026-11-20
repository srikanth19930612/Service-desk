// Phase 266: the reference's item-level cost center and GL code on the purchase order list, on real
// orders: custom view conditions on any line (is, is not keeping orders without one, empty, not empty),
// beside the order's own cost center, and the Data Export's item columns.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { PURCHASE_CRITERIA } from "@/lib/custom-view-catalogues";
import { customKindsOf } from "@/lib/custom-view-fields";
import { db } from "@/lib/db";
import type { Grant } from "@/lib/permissions";
import { purchaseExportCsv } from "@/lib/purchases/export-data";
import { closePurchase } from "@/lib/purchases/service";
import { getSetting, saveSetting } from "@/lib/settings";
import { parseCriteria, type Condition } from "@/lib/record-criteria";
import { criteriaWhere } from "@/lib/record-criteria-where";

const MARK = "@p266.int.test";
const P = "INTP266 ";
let nextNumber = 9_860_000;
let adminUser: CurrentUser;
const lookups = {} as Record<"ops" | "it" | "gl6100", string>;
const clock = { now: new Date(), zone: "Asia/Kolkata", firstWeekday: 1 };

async function cleanup() {
  const pos = (await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } })).map((p) => p.id);
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  await db.emailMessage.deleteMany({ where: { entityId: { in: pos } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: pos } }, { actorId: { in: uids } }] } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos } } });
  await db.costCenter.deleteMany({ where: { name: { startsWith: P } } });
  await db.glCode.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `admin${MARK}`, name: "P266 Admin", userType: "TECHNICIAN" } });
  const g = (action: string): Grant => ({ module: "purchases", action, scope: "ALL" });
  adminUser = { id: u.id, email: u.email, name: u.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds: [], grants: [g("view")] };
  lookups.ops = (await db.costCenter.create({ data: { name: `${P}Ops` } })).id;
  lookups.it = (await db.costCenter.create({ data: { name: `${P}IT` } })).id;
  lookups.gl6100 = (await db.glCode.create({ data: { name: `${P}6100` } })).id;
  const order = (title: string, lines: Prisma.PurchaseLineCreateWithoutOrderInput[], data: Partial<Prisma.PurchaseOrderUncheckedCreateInput> = {}) =>
    db.purchaseOrder.create({ data: { number: nextNumber++, title: `${P}${title}`, requestedById: u.id, lines: { create: lines }, ...data } });
  const line = (sortOrder: number, cc?: string, gl?: string): Prisma.PurchaseLineCreateWithoutOrderInput => ({
    description: "Item",
    quantity: 1,
    unitPrice: 10,
    sortOrder,
    ...(cc ? { costCenter: { connect: { id: cc } } } : {}),
    ...(gl ? { glCode: { connect: { id: gl } } } : {}),
  });
  // mixed: lines in Ops (with 6100) and IT (no GL code); single: a line in IT on an order whose own is Ops;
  // inherits: a line "Same as the order" on an order in Ops; bare: a line with neither, on an order with
  // neither; none: no lines, on an order in IT (no items, so no item cost center).
  await order("mixed", [line(0, lookups.ops, lookups.gl6100), line(1, lookups.it), line(2, lookups.ops, lookups.gl6100)]);
  await order("single", [line(0, lookups.it)], { costCenterId: lookups.ops });
  await order("inherits", [line(0)], { costCenterId: lookups.ops });
  await order("bare", [line(0)]);
  await order("none", [], { costCenterId: lookups.it });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** The test's orders a custom view's conditions keep. */
async function kept(conditions: Condition[]) {
  const kinds = await customKindsOf("purchases");
  const { criteria, dropped } = parseCriteria({ match: "all", conditions }, PURCHASE_CRITERIA, kinds);
  expect(dropped).toBe(0);
  const where = criteriaWhere(criteria, PURCHASE_CRITERIA, clock, kinds) as Prisma.PurchaseOrderWhereInput;
  const rows = await db.purchaseOrder.findMany({ where: { AND: [{ title: { startsWith: P } }, where] }, select: { title: true } });
  return rows.map((r) => r.title.slice(P.length)).sort();
}

describe("item-level cost center and GL code", () => {
  it("find orders with any line in a cost center, a line 'Same as the order' taking the order's", async () => {
    expect(await kept([{ field: "itemCostCenterId", operator: "is", value: [lookups.it] }])).toEqual(["mixed", "single"]);
    expect(await kept([{ field: "itemCostCenterId", operator: "is", value: [lookups.ops] }])).toEqual(["inherits", "mixed"]);
    // "Is not": no line has it, so orders with no lines, or none with a cost center, stay.
    expect(await kept([{ field: "itemCostCenterId", operator: "isNot", value: [lookups.it] }])).toEqual(["bare", "inherits", "none"]);
    expect(await kept([{ field: "itemCostCenterId", operator: "isEmpty" }])).toEqual(["bare", "none"]);
    expect(await kept([{ field: "itemCostCenterId", operator: "isNotEmpty" }])).toEqual(["inherits", "mixed", "single"]);
  });

  it("filter on the lines' GL codes, apart from the order's own cost center", async () => {
    expect(await kept([{ field: "itemGlCodeId", operator: "is", value: [lookups.gl6100] }])).toEqual(["mixed"]);
    expect(await kept([{ field: "costCenterId", operator: "is", value: [lookups.ops] }])).toEqual(["inherits", "single"]);
    expect(await kept([{ field: "costCenterId", operator: "is", value: [lookups.ops] }, { field: "itemCostCenterId", operator: "is", value: [lookups.it] }])).toEqual(["single"]);
  });

  it("count a line 'Same as the order' as having the order's for the closure rule", async () => {
    const rules = await getSetting("closureRules");
    const status = { status: "RECEIVED" as const };
    const inherits = await db.purchaseOrder.findFirstOrThrow({ where: { title: `${P}inherits` } });
    const bare = await db.purchaseOrder.findFirstOrThrow({ where: { title: `${P}bare` } });
    await db.purchaseOrder.updateMany({ where: { id: { in: [inherits.id, bare.id] } }, data: status });
    try {
      await saveSetting("closureRules", { ...rules, purchase: { ...rules.purchase, requiredFields: ["costCenter"] } });
      await expect(closePurchase(bare.id, { id: adminUser.id, name: adminUser.name, type: "user" })).rejects.toThrow("Add a cost centre on every line before closing the order.");
      await closePurchase(inherits.id, { id: adminUser.id, name: adminUser.name, type: "user" });
      expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: inherits.id } })).status).toBe("CLOSED");
    } finally {
      await saveSetting("closureRules", rules);
    }
  });

  it("are written in the Data Export, each once in line order", async () => {
    const file = (await purchaseExportCsv(adminUser, { view: "all", q: P.trim(), data: "view" }, [], { zone: "Asia/Kolkata" }))!;
    const row = (name: string) => file.split("\r\n").find((l) => l.includes(`,${P}${name},`))!;
    // Cost center, GL code, item cost center, item GL code, site.
    expect(row("mixed")).toContain(`,,,"${P}Ops, ${P}IT",${P}6100,`);
    expect(row("single")).toContain(`,${P}Ops,,${P}IT,,`);
    expect(row("inherits")).toContain(`,${P}Ops,,${P}Ops,,`);
    expect(row("none")).toContain(`,${P}IT,,,,`);
  });
});
