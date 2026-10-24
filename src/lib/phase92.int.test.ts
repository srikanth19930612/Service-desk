// Phase 92: vendors' prices for products and services (associated vendors), the defaults an
// order line takes from them, and the warranty received assets get.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { receiveGoods, savePurchase } from "@/lib/purchases/service";
import { lineDefaults, periodLabel, saveVendorItem, VendorItemError } from "@/lib/purchases/vendor-items";
import { getSetting } from "@/lib/settings";

const P = "INTP92 ";
const MARK = "@p92.int.test";
let adminId = "";
let vendorId = "";
let otherVendorId = "";
let productId = "";
let serviceId = "";
let base = "";

async function cleanup() {
  const orders = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: [...orders.map((o) => o.id), ...assets.map((a) => a.id)] } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
  await db.vendor.deleteMany({ where: { name: { startsWith: P } } });
  await db.product.deleteMany({ where: { name: { startsWith: P } } });
  await db.service.deleteMany({ where: { name: { startsWith: P } } });
  await db.currency.deleteMany({ where: { code: "XTS" } });
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.notification.deleteMany({ where: { userId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  base = (await getSetting("operations")).currency;
  adminId = (await db.user.create({ data: { email: `admin${MARK}`, name: "P92 Admin", userType: "TECHNICIAN" } })).id;
  vendorId = (await db.vendor.create({ data: { name: `${P}Dell` } })).id;
  otherVendorId = (await db.vendor.create({ data: { name: `${P}Other` } })).id;
  const type = await db.productType.findFirstOrThrow({ where: { kind: "IT" } });
  productId = (await db.product.create({ data: { name: `${P}Router`, productTypeId: type.id, cost: "1000.00" } })).id;
  serviceId = (await db.service.create({ data: { name: `${P}Training`, cost: "300.00" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("vendor prices", () => {
  it("are kept once per vendor and item, for a product or a service", async () => {
    const row = await saveVendorItem(null, { vendorId, productId, price: "2344", taxRate: "5", years: "1", months: "6", maintenanceVendorId: otherVendorId, comments: "Bulk deal" }, adminId);
    expect(Number(row.price)).toBe(2344);
    expect(row.periodMonths).toBe(18);
    expect(periodLabel(row.periodMonths)).toBe("1 yrs, 6 months");
    expect(row.maintenanceVendorId).toBe(otherVendorId);
    await expect(saveVendorItem(null, { vendorId, productId, price: "1" }, adminId)).rejects.toThrow("already has a price");
    await expect(saveVendorItem(null, { vendorId, productId, serviceId, price: "1" }, adminId)).rejects.toThrow(VendorItemError);
    await expect(saveVendorItem(null, { vendorId, productId: null, serviceId: null, price: "1" }, adminId)).rejects.toThrow("one product or one service");
    await expect(saveVendorItem(null, { vendorId, serviceId, price: "-1" }, adminId)).rejects.toThrow(VendorItemError);
    // A service has no maintenance vendor of its own.
    const svc = await saveVendorItem(null, { vendorId, serviceId, price: "250", years: "0", months: "3", maintenanceVendorId: otherVendorId }, adminId);
    expect(svc.maintenanceVendorId).toBeNull();
    // The database refuses a row pricing both at once.
    await expect(db.vendorItem.create({ data: { vendorId: otherVendorId, productId, serviceId, price: "1" } })).rejects.toThrow();
  });
});

describe("order line defaults", () => {
  it("take the vendor's price and tax only for an empty price, else the item's cost", async () => {
    const line = { vendorId, currency: null, productId, serviceId: null };
    expect(await lineDefaults({ ...line, price: null, taxRate: null })).toEqual({ unitPrice: 2344, taxRate: 5 });
    // An entered tax is kept with the vendor's price.
    expect(await lineDefaults({ ...line, price: null, taxRate: "0" })).toEqual({ unitPrice: 2344, taxRate: "0" });
    // An entered price is kept, and the vendor's tax does not come with it.
    expect(await lineDefaults({ ...line, price: "99", taxRate: null })).toEqual({ unitPrice: "99", taxRate: 0 });
    // Another vendor without a price, or no vendor: the item's cost.
    expect(await lineDefaults({ ...line, vendorId: otherVendorId, price: null, taxRate: null })).toEqual({ unitPrice: 1000, taxRate: 0 });
    expect(await lineDefaults({ ...line, vendorId: null, price: null, taxRate: null })).toEqual({ unitPrice: 1000, taxRate: 0 });
    expect(await lineDefaults({ ...line, productId: null, serviceId, price: null, taxRate: null })).toEqual({ unitPrice: 250, taxRate: 0 });
    expect(await lineDefaults({ ...line, productId: null, price: null, taxRate: null })).toEqual({ unitPrice: 0, taxRate: 0 });
  });

  it("convert base-currency prices into the order's currency", async () => {
    await db.currency.create({ data: { code: "XTS", name: "Test", symbol: "T", exchangeRate: "2.5" } });
    expect(await lineDefaults({ vendorId, currency: "XTS", productId, serviceId: null, price: null, taxRate: null })).toEqual({ unitPrice: 5860, taxRate: 5 });
    expect(await lineDefaults({ vendorId, currency: base, productId, serviceId: null, price: null, taxRate: null })).toEqual({ unitPrice: 2344, taxRate: 5 });
  });
});

describe("receiving", () => {
  it("dates each new asset's warranty from the vendor's warranty", async () => {
    const actor = { id: adminId, name: "P92 Admin", type: "user" as const };
    const po = await savePurchase(null, { title: `${P}Routers`, vendorId, lines: [{ productId, description: `${P}Router`, quantity: 2, unitPrice: 2344 }] }, actor);
    // Approval is not what this checks: the order goes straight to "ordered".
    await db.purchaseOrder.update({ where: { id: po.id }, data: { status: "ORDERED" } });
    const line = await db.purchaseLine.findFirstOrThrow({ where: { orderId: po.id } });
    await receiveGoods(po.id, { [line.id]: 2 }, actor);
    const assets = await db.asset.findMany({ where: { purchaseLineId: line.id } });
    expect(assets).toHaveLength(2);
    for (const a of assets) {
      const months = (a.warrantyExpiry!.getFullYear() - new Date().getFullYear()) * 12 + a.warrantyExpiry!.getMonth() - new Date().getMonth();
      expect(months).toBe(18);
    }
  });
});
