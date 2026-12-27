import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeAudit, markFound, startAudit } from "@/lib/assets/audits";
import { addToGroup, groupsWithCounts, saveGroup } from "@/lib/assets/groups";
import { createAsset } from "@/lib/assets/service";
import type { CurrentUser } from "@/lib/auth/user-context";
import { saveCi } from "@/lib/cmdb/service";
import { db } from "@/lib/db";
import { resourceLoad } from "@/lib/projects/resources";
import { saveProject } from "@/lib/projects/service";
import { decidePurchase, savePurchase, submitPurchase } from "@/lib/purchases/service";

const MARK = "@p15.int.test";
const P = "INTP15 ";
type Who = { id: string; name: string; type: "user" };
let a: Who;
let b: Who;
let c: Who;
let productId: string;

const user = (id: string, modules: string[] = ["assets", "projects"]): CurrentUser => ({
  id,
  email: `x${MARK}`,
  name: "x",
  userType: "TECHNICIAN",
  siteId: null,
  groupIds: [],
  siteIds: [],
  grants: modules.flatMap((module) => (["view", "edit", "create"] as const).map((action) => ({ module, action, scope: "ALL" as const }))),
});

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const pos = await db.purchaseOrder.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const projects = await db.project.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const ids = [...pos, ...assets, ...cis, ...projects].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.assetAudit.deleteMany({ where: { name: { startsWith: P } } });
  await db.purchaseOrder.deleteMany({ where: { id: { in: pos.map((x) => x.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((x) => x.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((x) => x.id) } } });
  await db.project.deleteMany({ where: { id: { in: projects.map((x) => x.id) } } });
  await db.recordField.deleteMany({ where: { key: { startsWith: "intp15" } } });
  await db.ciType.deleteMany({ where: { name: { startsWith: P }, parentId: { not: null } } });
  await db.ciType.deleteMany({ where: { name: { startsWith: P } } });
  await db.assetGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.purchaseApprovalLevel.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.role.deleteMany({ where: { name: `${P}Approver` } });
}

beforeAll(async () => {
  await cleanup();
  // Phase 507: a step asks only people whose role lets them approve the order.
  const roleId = (await db.role.create({ data: { name: `${P}Approver`, permissions: { create: [{ module: "purchases", action: "approve", scope: "ALL" }] } } })).id;
  const mk = async (k: string) => {
    const u = await db.user.create({ data: { email: `${k}${MARK}`, name: `P15 ${k}`, userType: "TECHNICIAN", roles: { create: { roleId } } } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  [a, b, c] = await Promise.all([mk("a"), mk("b"), mk("c")]);
  productId = (await db.product.findFirstOrThrow({ where: { name: "Standard business laptop 14-inch" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("purchase approval chains", () => {
  it("need every level the total reaches, in order, by that level's approvers", async () => {
    await db.purchaseApprovalLevel.create({ data: { name: `${P}Manager`, minTotal: "0", approverIds: [b.id] } });
    await db.purchaseApprovalLevel.create({ data: { name: `${P}Finance`, minTotal: "1000", approverIds: [c.id] } });
    try {
      const big = await savePurchase(null, { title: `${P}Laptops`, lines: [{ description: "Laptop", quantity: 2, unitPrice: 900 }] }, a);
      await submitPurchase(big.id, a);
      const steps = await db.purchaseApproval.findMany({ where: { orderId: big.id }, orderBy: { sortOrder: "asc" } });
      expect(steps.map((s) => s.levelName)).toEqual([`${P}Manager`, `${P}Finance`]);
      await expect(decidePurchase(big.id, true, null, c)).rejects.toThrow(/Only the approvers for "INTP15 Manager"/);
      await decidePurchase(big.id, true, null, b);
      expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: big.id } })).status).toBe("PENDING_APPROVAL");
      await decidePurchase(big.id, true, null, c);
      expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: big.id } })).status).toBe("APPROVED");

      const small = await savePurchase(null, { title: `${P}Mouse`, lines: [{ description: "Mouse", quantity: 1, unitPrice: 20 }] }, a);
      await submitPurchase(small.id, a);
      expect(await db.purchaseApproval.count({ where: { orderId: small.id } })).toBe(1);
      await decidePurchase(small.id, false, "Use the spare one", b);
      expect((await db.purchaseOrder.findUniqueOrThrow({ where: { id: small.id } })).status).toBe("REJECTED");
    } finally {
      await db.purchaseApprovalLevel.deleteMany({ where: { name: { startsWith: P } } });
    }
  });
});

describe("dynamic groups and physical audits", () => {
  it("group by conditions, and audit a site: found, unexpected and missing", async () => {
    const site = await db.site.create({ data: { name: `${P}Branch` } });
    const [x, y] = await Promise.all([
      createAsset({ name: `${P}Laptop X`, productId, siteId: site.id }, a),
      createAsset({ name: `${P}Laptop Y`, productId, siteId: site.id }, a),
    ]);
    const elsewhere = await createAsset({ name: `${P}Laptop Z`, productId }, a);

    const g = await saveGroup(null, { name: `${P}Branch kit`, kind: "DYNAMIC", criteria: { siteId: site.id, bogus: "1" } }, a);
    expect(g.criteria).toEqual({ siteId: site.id });
    expect((await groupsWithCounts(user(a.id))).find((x) => x.id === g.id)?.count).toBe(2);
    await expect(addToGroup(user(a.id), g.id, [elsewhere.id], a)).rejects.toThrow(/dynamic group/);
    await expect(saveGroup(null, { name: `${P}Empty`, kind: "DYNAMIC", criteria: {} }, a)).rejects.toThrow(/at least one condition/);

    const audit = await startAudit(user(a.id), { name: `${P}Branch audit`, siteId: site.id }, a);
    expect(await db.assetAuditItem.count({ where: { auditId: audit.id } })).toBe(2);
    expect((await markFound(user(a.id), audit.id, x.tag.toLowerCase(), a)).already).toBe(false);
    expect((await markFound(user(a.id), audit.id, x.tag, a)).already).toBe(true);
    expect((await markFound(user(a.id), audit.id, elsewhere.tag, a)).unexpected).toBe(true);
    await expect(markFound(user(a.id), audit.id, "NO-SUCH-TAG", a)).rejects.toThrow(/No asset/);
    expect((await closeAudit(user(a.id), audit.id, a)).missing).toBe(1);
    const missing = await db.assetAuditItem.findFirstOrThrow({ where: { auditId: audit.id, status: "MISSING" } });
    expect(missing.assetId).toBe(y.id);
    await expect(markFound(user(a.id), audit.id, y.tag, a)).rejects.toThrow(/closed/);
  });
});

describe("CI type fields", () => {
  it("come from the type and the types above it, and only apply for the type they were shown for", async () => {
    const parent = await db.ciType.create({ data: { name: `${P}Hardware` } });
    const child = await db.ciType.create({ data: { name: `${P}Server`, parentId: parent.id } });
    await db.recordField.create({ data: { module: "CI", ciTypeId: parent.id, key: "intp15_rack", label: "Rack" } });
    await db.recordField.create({ data: { module: "CI", ciTypeId: child.id, key: "intp15_os", label: "Operating system", required: true } });
    const who = { id: a.id, name: a.name, type: "user" as const };

    await expect(saveCi(null, { name: `${P}Web 1`, ciTypeId: child.id }, who, { custom: { intp15_rack: "R2" }, customType: child.id })).rejects.toMatchObject({ fieldErrors: { "cf.intp15_os": ["Required."] } });
    const ci = await saveCi(null, { name: `${P}Web 1`, ciTypeId: child.id }, who, { custom: { intp15_rack: "R2", intp15_os: "Linux" }, customType: child.id });
    expect(ci.customFields).toEqual({ intp15_rack: "R2", intp15_os: "Linux" });
    // Saved with another type than the fields were shown for: values left alone, nothing required.
    const moved = await saveCi(ci.id, { name: `${P}Web 1`, ciTypeId: parent.id }, who, { custom: {}, customType: child.id });
    expect(moved.customFields).toEqual({ intp15_rack: "R2", intp15_os: "Linux" });
  });
});

describe("project resources", () => {
  it("add up open tasks, the estimate still to do and time logged per person", async () => {
    const p = await saveProject(null, { title: `${P}Move` }, { id: a.id, name: a.name, type: "user" });
    await db.projectTask.createMany({
      data: [
        { projectId: p.id, title: "Pack", ownerId: b.id, estimatedHours: 10, percent: 40 },
        { projectId: p.id, title: "Label", ownerId: b.id, estimatedHours: 4, percent: 0, dueDate: new Date(Date.now() - 86_400_000) },
        { projectId: p.id, title: "Done", ownerId: b.id, estimatedHours: 8, status: "COMPLETED", percent: 100 },
      ],
    });
    await db.timeEntry.create({ data: { projectId: p.id, technicianId: b.id, minutes: 90 } });
    const rows = await resourceLoad(user(a.id), { projectId: p.id });
    expect(rows.find((r) => r.userId === b.id)).toMatchObject({ openTasks: 2, remainingHours: 10, overdueTasks: 1, loggedMinutes: 90 });
    expect(rows.find((r) => r.userId === a.id)).toMatchObject({ openTasks: 0, projects: 1 });
  });
});
