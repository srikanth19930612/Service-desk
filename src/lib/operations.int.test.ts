import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { contractState, renewContract, saveContract, sendContractReminders } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { nextRunAfter, runDueMaintenance, saveSchedule } from "@/lib/maintenance/service";
import { projectAccess, projectProgress, projectWhereFor, saveProject, setMember } from "@/lib/projects/service";
import { decidePurchase, markOrdered, receiveGoods, savePurchase, submitPurchase } from "@/lib/purchases/service";

const MARK = "@ops.int.test";
let alice: { id: string; name: string; type: "user" };
let bob: { id: string; name: string; type: "user" };
let productId: string;

async function cleanup() {
  const contracts = await db.contract.findMany({ where: { name: { startsWith: "INTOP " } }, select: { id: true } });
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: "INTOP " } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: "INTOP " } }, select: { id: true } });
  const schedules = await db.maintenanceSchedule.findMany({ where: { name: { startsWith: "INTOP " } }, select: { id: true } });
  const ids = [...contracts, ...pos, ...projects, ...schedules].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.asset.deleteMany({ where: { purchaseLine: { order: { title: { startsWith: "INTOP " } } } } });
  await db.contract.updateMany({ where: { id: { in: contracts.map((c) => c.id) } }, data: { renewedFromId: null } });
  await db.contract.deleteMany({ where: { id: { in: contracts.map((c) => c.id) } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((p) => p.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((p) => p.id) } } });
  await db.maintenanceSchedule.deleteMany({ where: { id: { in: schedules.map((s) => s.id) } } });
  const reqs = await db.request.findMany({ where: { subject: { startsWith: "INTOP " } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Request", entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const a = await db.user.create({ data: { email: `alice${MARK}`, name: "OP Alice", userType: "TECHNICIAN" } });
  const b = await db.user.create({ data: { email: `bob${MARK}`, name: "OP Bob", userType: "TECHNICIAN" } });
  alice = { id: a.id, name: a.name, type: "user" };
  bob = { id: b.id, name: b.name, type: "user" };
  productId = (await db.product.findFirstOrThrow({ where: { name: "27-inch monitor" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const days = (n: number) => new Date(Date.now() + n * 86_400_000);

describe("contracts", () => {
  it("reminds once per end date, again after the end date moves, and renews", async () => {
    const c = await saveContract(null, { name: "INTOP Printer lease", startDate: days(-300), endDate: days(10), notifyDaysBefore: 30, notifyUserIds: [bob.id] }, { ...alice });
    expect(contractState(c)).toBe("EXPIRING");
    expect((await sendContractReminders()).reminders).toBeGreaterThanOrEqual(1);
    const mails = () => db.emailMessage.count({ where: { entityType: "Contract", entityId: c.id } });
    expect(await mails()).toBe(1);
    await sendContractReminders();
    expect(await mails()).toBe(1);
    await saveContract(c.id, { name: "INTOP Printer lease", startDate: days(-300), endDate: days(20), notifyDaysBefore: 30, notifyUserIds: [bob.id] }, { ...alice });
    await sendContractReminders();
    expect(await mails()).toBe(2);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { entityType: "Contract", entityId: c.id } });
    expect(mail.toAddresses.sort()).toEqual([`alice${MARK}`, `bob${MARK}`]);

    const renewed = await renewContract(c.id, days(400), { ...alice });
    expect(renewed.startDate.getTime()).toBeGreaterThan(days(20).getTime() - 86_400_000);
    await expect(renewContract(c.id, days(500), { ...alice })).rejects.toThrow(/already been renewed/);
    await expect(saveContract(null, { name: "INTOP Bad", startDate: days(5), endDate: days(1) }, { ...alice })).rejects.toThrow(/highlighted/);
  });
});

describe("purchase orders", () => {
  it("cannot be approved by the requester, and receives goods into assets exactly once", async () => {
    const po = await savePurchase(null, { title: "INTOP Monitors", lines: [{ productId, description: "Monitor", quantity: 3, unitPrice: 280 }, { description: "Cables", quantity: 2, unitPrice: 5 }] }, alice);
    await submitPurchase(po.id, alice);
    await expect(decidePurchase(po.id, true, null, alice)).rejects.toThrow(/your own order/);
    await expect(decidePurchase(po.id, false, " ", bob)).rejects.toThrow(/why you reject/);
    await decidePurchase(po.id, true, null, bob);
    await expect(receiveGoods(po.id, { x: 1 }, alice)).rejects.toThrow(/Only ordered goods/);
    await markOrdered(po.id, alice);
    const lines = await db.purchaseLine.findMany({ where: { orderId: po.id }, orderBy: { sortOrder: "asc" } });
    await expect(receiveGoods(po.id, { [lines[0].id]: 4 }, alice)).rejects.toThrow(/Only 3 more/);
    // Two clicks at once: one succeeds, the other finds nothing left to receive.
    const results = await Promise.allSettled([receiveGoods(po.id, { [lines[0].id]: 3 }, alice), receiveGoods(po.id, { [lines[0].id]: 3 }, alice)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const assets = await db.asset.findMany({ where: { purchaseLineId: lines[0].id }, include: { state: true } });
    expect(assets).toHaveLength(3);
    expect(assets.every((a) => a.state.systemKey === "in_store" && Number(a.purchaseCost) === 280)).toBe(true);
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe("PARTLY_RECEIVED");
    await receiveGoods(po.id, { [lines[1].id]: 2 }, alice);
    expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe("RECEIVED");
    expect(await db.asset.count({ where: { purchaseLineId: lines[1].id } })).toBe(0);
  });
});

describe("preventive maintenance", () => {
  it("computes the next run in the schedule's zone", () => {
    const t = { startsAt: new Date("2026-10-19T03:30:00Z"), recurrence: "WEEKLY" as const, interval: 1, weekdays: [1, 4], until: null, timeZone: "Asia/Kolkata" };
    expect(nextRunAfter(t, new Date("2026-10-19T04:00:00Z"))?.toISOString()).toBe("2026-10-22T03:30:00.000Z");
    expect(nextRunAfter({ ...t, recurrence: "NONE" }, new Date("2026-10-20T00:00:00Z"))).toBeNull();
    expect(nextRunAfter({ ...t, until: new Date("2026-10-21T00:00:00Z") }, new Date("2026-10-19T04:00:00Z"))).toBeNull();
  });

  it("raises one request after downtime, then moves to the next future run", async () => {
    const s = await saveSchedule(
      null,
      { name: "INTOP Backup check", kind: "REQUEST", subject: "INTOP Check last night's backups", requesterId: alice.id, startsAt: days(-10), recurrence: "DAILY", interval: 1, timeZone: "UTC" },
      alice.id,
    );
    // Pretend the worker was down for three days.
    await db.maintenanceSchedule.update({ where: { id: s.id }, data: { nextRunAt: days(-3) } });
    const [a, b] = await Promise.all([runDueMaintenance(), runDueMaintenance()]);
    expect(a.raised + b.raised).toBe(1);
    expect(await db.request.count({ where: { subject: "INTOP Check last night's backups" } })).toBe(1);
    const after = await db.maintenanceSchedule.findUniqueOrThrow({ where: { id: s.id } });
    expect(after.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    expect(after.runCount).toBe(1);
  });
});

describe("projects", () => {
  it("limits narrow access to members and weights progress by estimate", async () => {
    const p = await saveProject(null, { title: "INTOP Office move" }, alice);
    const asBob = { id: bob.id, grants: [{ module: "projects", action: "edit", scope: "OWN" as const }], groupIds: [], siteIds: [] };
    const visible = async () => db.project.count({ where: { AND: [projectWhereFor(asBob, "edit")!, { id: p.id }] } });
    expect(await visible()).toBe(0);
    // A project manager may edit the project; a team member may work on its tasks only.
    await setMember(p.id, bob.id, "prole_manager", alice);
    expect(await visible()).toBe(1);
    await setMember(p.id, bob.id, "prole_member", alice);
    expect(await visible()).toBe(0);
    const bobAccess = await projectAccess({ ...asBob, grants: [...asBob.grants, { module: "projects", action: "view", scope: "OWN" }] }, p.id);
    expect(bobAccess).toMatchObject({ projects: { edit: false }, tasks: { add: true, edit: true, delete: false }, manageMembers: false });
    await expect(setMember(p.id, alice.id, null, alice)).rejects.toThrow(/project manager stays/);
    // Stakeholders can see the project but not change it, and only the manager manages people.
    await setMember(p.id, bob.id, "prole_stakeholder", alice);
    expect(await visible()).toBe(0);
    expect(await db.project.count({ where: { AND: [projectWhereFor({ ...asBob, grants: [{ module: "projects", action: "view", scope: "OWN" }] }, "view")!, { id: p.id }] } })).toBe(1);
    const viewOwn = { module: "projects", action: "view", scope: "OWN" as const };
    expect((await projectAccess({ ...asBob, grants: [...asBob.grants, viewOwn] }, p.id))?.manageMembers).toBe(false);
    expect((await projectAccess({ ...asBob, id: alice.id, grants: [...asBob.grants, viewOwn] }, p.id))?.manageMembers).toBe(true);
    expect(projectProgress([{ percent: 100, estimatedHours: 1 }, { percent: 0, estimatedHours: 3 }])).toBe(25);
    expect(projectProgress([])).toBe(0);
  });
});
