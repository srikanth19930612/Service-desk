// Phase 69: purchase default values — tax on shipping, default approvers, the PO owner as
// approver and approval limits.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { approvalChain, canDecideStep, decidePurchase, orderTotal, savePurchase, submitPurchase } from "@/lib/purchases/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p69.int.test";
const P = "INTP69 ";
type Who = { id: string; name: string; type: "user" };
let requester: Who;
let b: Who;
let c: Who;
let owner: Who;
let ops: Awaited<ReturnType<typeof getSetting<"operations">>>;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: pos.map((p) => p.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: pos.map((p) => p.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.purchaseApprovalLevel.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
  await db.role.deleteMany({ where: { name: `${P}Approver` } });
}

const set = (over: Partial<typeof ops>) => saveSetting("operations", { ...ops, ...over });
const order = (title: string, unitPrice: number, extra: object = {}) =>
  savePurchase(null, { title: `${P}${title}`, lines: [{ description: "Item", quantity: 1, unitPrice }], ...extra }, requester);

beforeAll(async () => {
  ops = await getSetting("operations");
  await cleanup();
  // Phase 507: a step asks only people whose role lets them approve the order.
  const roleId = (await db.role.create({ data: { name: `${P}Approver`, permissions: { create: [{ module: "purchases", action: "approve", scope: "ALL" }] } } })).id;
  const mk = async (k: string) => {
    const u = await db.user.create({ data: { email: `${k}${MARK}`, name: `P69 ${k}`, userType: "TECHNICIAN", roles: { create: { roleId } } } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  [requester, b, c, owner] = await Promise.all([mk("requester"), mk("b"), mk("c"), mk("owner")]);
});

afterAll(async () => {
  await saveSetting("operations", ops);
  await cleanup();
  await db.$disconnect();
});

describe("tax on shipping", () => {
  it("is fixed on each order when it is created, so a later change leaves its total alone", async () => {
    await set({ poTaxShipping: true });
    const taxed = await order("Taxed", 100, { shippingCost: 50, salesTaxPercent: 10 });
    expect(taxed.taxShipping).toBe(true);
    await set({ poTaxShipping: false });
    const plain = await order("Plain", 100, { shippingCost: 50, salesTaxPercent: 10 });
    expect(plain.taxShipping).toBe(false);
    const reload = async (id: string) => {
      const po = await db.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
      return orderTotal(po.lines, po);
    };
    expect(await reload(taxed.id)).toBe(165);
    expect(await reload(plain.id)).toBe(160);
  });
});

describe("default approvers and the owner", () => {
  it("ask them first, as their own step, without the requester", async () => {
    await set({ poDefaultApproverIds: [b.id, requester.id], poOwnerApprover: true });
    const chain = await approvalChain(db, 100, { requestedById: requester.id, ownerId: owner.id });
    expect(chain[0]).toEqual({ levelName: "Default approvers", approverIds: expect.arrayContaining([b.id, owner.id]) });
    expect(chain[0].approverIds).not.toContain(requester.id);
  });

  it("skip the step when nobody is left in it (an empty list would open it to anyone)", async () => {
    await set({ poDefaultApproverIds: [requester.id], poOwnerApprover: true });
    const chain = await approvalChain(db, 100, { requestedById: requester.id, ownerId: requester.id });
    expect(chain.some((s) => s.levelName === "Default approvers")).toBe(false);
    await set({ poDefaultApproverIds: [], poOwnerApprover: false });
    expect((await approvalChain(db, 100, { requestedById: requester.id, ownerId: owner.id })).some((s) => s.levelName === "Default approvers")).toBe(false);
  });
});

describe("approval limits", () => {
  it("let only approvers whose limit covers the total decide, and refuse orders nobody may approve", async () => {
    await set({ poDefaultApproverIds: [b.id], poOwnerApprover: false, poApproverLimit: true });
    await db.user.update({ where: { id: b.id }, data: { poApprovalLimit: "150" } });
    const big = await order("Big", 400);
    await expect(submitPurchase(big.id, requester)).rejects.toThrow(/approval limit that covers this order/);

    await set({ poDefaultApproverIds: [b.id, c.id], poOwnerApprover: false, poApproverLimit: true });
    const both = await order("Both", 400);
    await submitPurchase(both.id, requester);
    expect(await canDecideStep(both.id, b.id)).toBe(false);
    expect(await canDecideStep(both.id, c.id)).toBe(true);
    await expect(decidePurchase(both.id, true, null, b)).rejects.toThrow(/above your approval limit/);
    // Rejecting is not limited.
    await decidePurchase(both.id, false, "Not now", b);
  });

  it("leave approvers free when limits are off, and orders in another currency unlimited", async () => {
    await set({ poDefaultApproverIds: [b.id], poOwnerApprover: false, poApproverLimit: false });
    const off = await order("Limits off", 400);
    await submitPurchase(off.id, requester);
    expect(await canDecideStep(off.id, b.id)).toBe(true);

    await set({ poDefaultApproverIds: [b.id], poOwnerApprover: false, poApproverLimit: true });
    // An order in a currency that is not listed (any more) has no rate, so it is not limited.
    // XTS is ISO's code reserved for tests, so no desk lists it.
    const foreign = await order("Foreign", 400);
    await db.purchaseOrder.update({ where: { id: foreign.id }, data: { currency: "XTS" } });
    await submitPurchase(foreign.id, requester);
    expect(await canDecideStep(foreign.id, b.id)).toBe(true);
  });
});
