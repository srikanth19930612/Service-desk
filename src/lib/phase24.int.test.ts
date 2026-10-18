import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addInvoice, addPayment } from "@/lib/purchases/billing";
import { markOrdered, orderTotal, savePurchase } from "@/lib/purchases/service";
import { addWorklog } from "@/lib/requests/service-extras";
import { createRequest } from "@/lib/requests/service";
import { addLog } from "@/lib/work/items";

const MARK = "@p24.int.test";
const P = "INTP24 ";
let tech: { id: string; name: string; type: "user" };
let requesterId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.purchaseOrder.deleteMany({ where: { title: { startsWith: P } } });
  await db.project.deleteMany({ where: { title: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P24 Tech", userType: "TECHNICIAN", costPerHour: "600.00" } });
  tech = { id: t.id, name: t.name, type: "user" };
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P24 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("cost of logged time", () => {
  it("uses the technician's hourly cost at the time, plus other charges", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}costed`, requesterId }, tech);
    const log = await addWorklog(r.id, { minutes: 90, otherCharges: 150 }, tech);
    expect(Number(log.cost)).toBe(900);
    expect(Number(log.otherCharges)).toBe(150);
    const project = await db.project.create({ data: { title: `${P}Rollout`, number: 900000 + Math.floor(Math.random() * 99999) } });
    const entry = await addLog({ kind: "project", id: project.id }, { minutes: 30 }, tech);
    expect(Number(entry.cost)).toBe(300);
  });
});

describe("purchase order totals, invoices and payments", () => {
  it("store the full totals and track what is still owed", async () => {
    const po = await savePurchase(
      null,
      { title: `${P}Phones`, lines: [{ description: "Phone", quantity: 10, unitPrice: 1000, taxRate: 5, partNumber: "PH-14" }], discountPercent: 10, shippingCost: 50, costAdjustment: -5 },
      tech,
    );
    const full = await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id }, include: { lines: true } });
    expect(full.lines[0].partNumber).toBe("PH-14");
    // 10 x 1000 x 1.05 = 10500; -10% = 9450; +50 -5 = 9495
    expect(orderTotal(full.lines, full)).toBe(9495);

    await expect(addInvoice(po.id, { number: "INV-1", invoiceDate: "2026-10-18", amount: 9495 }, tech.id)).rejects.toThrow(/once the order is placed/);
    await db.purchaseOrder.update({ where: { id: po.id }, data: { status: "APPROVED" } });
    await markOrdered(po.id, tech);
    const inv = await addInvoice(po.id, { number: "INV-1", invoiceDate: "2026-10-18", amount: 9495 }, tech.id);
    await expect(addPayment(po.id, { paidAt: "2026-10-19", amount: 0 }, tech.id)).rejects.toThrow(/highlighted/);
    await addPayment(po.id, { paidAt: "2026-10-19", amount: 5000, invoiceId: inv.id, method: "Bank transfer" }, tech.id);
    const paid = await db.purchasePayment.aggregate({ where: { orderId: po.id }, _sum: { amount: true } });
    expect(Number(paid._sum.amount)).toBe(5000);
  });
});
