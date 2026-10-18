import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { lowStock, startRestockOrders, suggestedQuantity } from "@/lib/replenishment";

const MARK = "@p25.int.test";
const P = "INTP25 ";
let user: Parameters<typeof startRestockOrders>[0];

async function cleanup() {
  await db.purchaseOrder.deleteMany({ where: { title: { contains: P } } });
  await db.consumable.deleteMany({ where: { name: { startsWith: P } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `buyer${MARK}`, name: "P25 Buyer", userType: "TECHNICIAN" } });
  user = {
    id: u.id,
    name: u.name,
    groupIds: [],
    siteIds: [],
    grants: ["assets", "purchases"].flatMap((module) => (["view", "create", "edit"] as const).map((action) => ({ module, action, scope: "ALL" as const }))),
  };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("replenishment", () => {
  it("lists consumables at or below their level and starts one draft order per vendor", async () => {
    expect(suggestedQuantity({ quantity: 1, reorderLevel: 5, reorderQuantity: null })).toBe(9);
    expect(suggestedQuantity({ quantity: 1, reorderLevel: 5, reorderQuantity: 20 })).toBe(20);
    const vendor = await db.vendor.create({ data: { name: `${P}Supplies` } });
    const a = await db.consumable.create({ data: { name: `${P}Toner`, quantity: 1, reorderLevel: 3, reorderQuantity: 10, vendorId: vendor.id, unitCost: "45.00" } });
    const b = await db.consumable.create({ data: { name: `${P}Paper`, quantity: 3, reorderLevel: 3, vendorId: vendor.id } });
    const c = await db.consumable.create({ data: { name: `${P}Cables`, quantity: 0, reorderLevel: 2 } });
    await db.consumable.create({ data: { name: `${P}Plenty`, quantity: 50, reorderLevel: 3 } });
    const low = ((await lowStock(user)) ?? []).filter((x) => x.name.startsWith(P)).map((x) => x.name).sort();
    expect(low).toEqual([`${P}Cables`, `${P}Paper`, `${P}Toner`]);

    const ids = await startRestockOrders(user, [a.id, b.id, c.id]);
    expect(ids).toHaveLength(2);
    const orders = await db.purchaseOrder.findMany({ where: { id: { in: ids } }, include: { lines: true } });
    const withVendor = orders.find((o) => o.vendorId === vendor.id)!;
    expect(withVendor.status).toBe("DRAFT");
    expect(withVendor.lines.map((l) => [l.description, l.quantity, Number(l.unitPrice)]).sort()).toEqual([
      [`${P}Paper`, 3, 0],
      [`${P}Toner`, 10, 45],
    ]);
  });
});
