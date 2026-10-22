// Phase 63: contract relationships, associated purchase orders and the renewal chain.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { linkPurchaseOrder, renewalChain, setParent } from "@/lib/contracts/relations";
import { daysToExpire, renewContract, saveContract } from "@/lib/contracts/service";

const MARK = "@p63.int.test";
const P = "INTP63 ";
let actor: { id: string; name: string; type: "user" };
const DAY = 86_400_000;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const contracts = await db.contract.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...contracts, ...pos].map((x) => x.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.contract.updateMany({ where: { id: { in: contracts.map((c) => c.id) } }, data: { parentId: null, renewedFromId: null } });
  await db.contract.deleteMany({ where: { id: { in: contracts.map((c) => c.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P63 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const contract = (name: string, end: number | null = 100) =>
  saveContract(null, { name: `${P}${name}`, startDate: new Date(Date.now() - 30 * DAY), endDate: end === null ? null : new Date(Date.now() + end * DAY) }, actor);

describe("contract relationship", () => {
  it("sets and removes a parent, and refuses loops at any depth", async () => {
    const top = await contract("Master");
    const mid = await contract("Region");
    const leaf = await contract("Site");
    await setParent(mid.id, top.id, actor);
    await setParent(leaf.id, mid.id, actor);
    await expect(setParent(top.id, top.id, actor)).rejects.toThrow(/part of itself/);
    // Making the top part of its grandchild would close a loop.
    await expect(setParent(top.id, leaf.id, actor)).rejects.toThrow(/part of itself/);
    expect((await db.contract.findUniqueOrThrow({ where: { id: leaf.id } })).parentId).toBe(mid.id);
    expect(await db.auditLog.count({ where: { entityId: mid.id, action: "contract.child_added" } })).toBe(1);
    // The edit form follows the same rule.
    await expect(saveContract(top.id, { name: `${P}Master`, startDate: new Date(Date.now() - 30 * DAY), endDate: new Date(Date.now() + 100 * DAY), parentId: leaf.id }, actor)).rejects.toThrow(/part of itself/);
    await setParent(leaf.id, null, actor);
    expect((await db.contract.findUniqueOrThrow({ where: { id: leaf.id } })).parentId).toBeNull();
    expect(await db.auditLog.count({ where: { entityId: mid.id, action: "contract.child_removed" } })).toBe(1);
  });
});

describe("purchase orders", () => {
  it("are associated once and dissociated", async () => {
    const c = await contract("Printers");
    const u = await db.user.findFirstOrThrow({ where: { email: `tech${MARK}` } });
    const po = await db.purchaseOrder.create({ data: { number: 9_630_001, title: `${P}Toner`, requestedById: u.id } });
    await linkPurchaseOrder(c.id, po.id, true, actor);
    await linkPurchaseOrder(c.id, po.id, true, actor);
    expect(await db.contractPurchaseOrder.count({ where: { contractId: c.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: c.id, action: "contract.po_linked" } })).toBe(1);
    await linkPurchaseOrder(c.id, po.id, false, actor);
    expect(await db.contractPurchaseOrder.count({ where: { contractId: c.id } })).toBe(0);
  });
});

describe("renewals", () => {
  it("list the whole chain from any contract in it, with who renewed", async () => {
    const first = await contract("Lease", 5);
    const second = await renewContract(first.id, new Date(Date.now() + 400 * DAY), actor);
    const third = await renewContract(second.id, new Date(Date.now() + 800 * DAY), { id: null, name: "System", type: "system" });
    for (const at of [first.id, second.id, third.id]) {
      const chain = await renewalChain(at);
      expect(chain.map((r) => r.id)).toEqual([first.id, second.id, third.id]);
    }
    const chain = await renewalChain(first.id);
    expect(chain.map((r) => r.renewedBy)).toEqual([null, "P63 Tech", "Automatically"]);
  });

  it("days to expire count whole days, and none for an indefinite contract", () => {
    const now = new Date("2026-10-22T10:00:00Z");
    expect(daysToExpire(new Date("2026-10-25T10:00:00Z"), now)).toBe(3);
    expect(daysToExpire(new Date("2026-10-20T10:00:00Z"), now)).toBe(-2);
    expect(daysToExpire(null, now)).toBeNull();
  });
});
