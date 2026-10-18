import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { activityWhereFor, createActivity, deleteActivity, updateActivity, type ActivityUser } from "@/lib/activities";
import { bulkUpdateAssets } from "@/lib/assets/bulk";
import { createAsset, type AssetActor } from "@/lib/assets/service";
import { assetTree } from "@/lib/assets/tree";
import type { CurrentUser } from "@/lib/auth/user-context";
import { createConsumable, moveStock } from "@/lib/consumables";
import { db } from "@/lib/db";
import { listTasks } from "@/lib/my-tasks";
import { advanceRelease, createRelease } from "@/lib/releases/service";
import { createRequest } from "@/lib/requests/service";

const MARK = "@p11.int.test";
const P = "INTP11 ";
let creator: ActivityUser;
let owner: ActivityUser;
let outsider: ActivityUser;
let groupId: string;
let requesterId: string;
let assetActor: AssetActor;

const asCurrent = (u: ActivityUser, scope: "ALL" | "OWN" = "ALL"): CurrentUser => ({
  id: u.id,
  email: `x${MARK}`,
  name: u.name,
  userType: u.userType,
  siteId: null,
  groupIds: u.groupIds,
  siteIds: [],
  grants: [
    { module: "assets", action: "view", scope },
    { module: "assets", action: "edit", scope },
  ],
});

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const acts = await db.activity.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const cons = await db.consumable.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const rels = await db.release.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const reqs = await db.request.findMany({ where: { requesterId: { in: uids } }, select: { id: true } });
  const ids = [...acts, ...assets, ...cons, ...rels, ...reqs].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { toAddresses: { hasSome: [`creator${MARK}`, `owner${MARK}`, `receiver${MARK}`] } }] } });
  await db.activity.deleteMany({ where: { id: { in: acts.map((a) => a.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.consumable.deleteMany({ where: { id: { in: cons.map((c) => c.id) } } });
  await db.release.deleteMany({ where: { id: { in: rels.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.releaseTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (key: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => db.user.create({ data: { email: `${key}${MARK}`, name: `P11 ${key}`, userType } });
  const [c, o, x, r] = await Promise.all([mk("creator"), mk("owner"), mk("outsider"), mk("receiver", "REQUESTER")]);
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Facilities` } })).id;
  creator = { id: c.id, name: c.name, userType: "TECHNICIAN", groupIds: [] };
  owner = { id: o.id, name: o.name, userType: "TECHNICIAN", groupIds: [] };
  outsider = { id: x.id, name: x.name, userType: "TECHNICIAN", groupIds: [] };
  requesterId = r.id;
  assetActor = { id: c.id, name: c.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("activities", () => {
  it("are seen by every technician, changed by owner, creator or group, deleted by the creator", async () => {
    const a = await createActivity({ title: `${P}Renew the certificate`, ownerId: owner.id, groupId }, creator);
    expect(await db.emailMessage.count({ where: { entityType: "Activity", entityId: a.id, toAddresses: { has: `owner${MARK}` } } })).toBe(1);

    await updateActivity(a.id, { status: "IN_PROGRESS" }, owner);
    await expect(updateActivity(a.id, { status: "COMPLETED" }, outsider)).rejects.toThrow(/cannot change/);
    const member = { ...outsider, groupIds: [groupId] };
    const done = await updateActivity(a.id, { status: "COMPLETED" }, member);
    expect(done.completedAt).not.toBeNull();
    expect((await updateActivity(a.id, { status: "OPEN" }, creator)).completedAt).toBeNull();

    expect(activityWhereFor({ ...outsider, userType: "REQUESTER" }, "view")).toBeNull();
    await expect(createActivity({ title: `${P}x` }, { ...outsider, userType: "REQUESTER" })).rejects.toThrow(/technicians/);
    await expect(createActivity({ title: `${P}x`, ownerId: requesterId }, creator)).rejects.toThrow(/active technician/);

    const mine = await listTasks(asCurrent(owner), { who: "mine", open: true });
    expect(mine.rows.find((r) => r.id === a.id)).toMatchObject({ module: "Activity", href: `/activities/${a.id}` });

    await expect(deleteActivity(a.id, owner)).rejects.toThrow(/created/);
    await deleteActivity(a.id, creator);
    expect(await db.activity.count({ where: { id: a.id } })).toBe(0);
  });
});

describe("release templates", () => {
  it("fill empty fields, add staged tasks that gate the stage, and record the template", async () => {
    const t = await db.releaseTemplate.create({
      data: {
        name: `${P}Quarterly patch`,
        defaults: { rolloutPlan: "Ring 0, then everyone", description: "From the template" },
        tasks: [{ stage: "submission", title: "Attach the change list" }, { stage: "testing", title: "Run the regression suite" }, { stage: "bogus", title: "Unstaged" }],
      },
    });
    const actor = { id: creator.id, name: creator.name, type: "user" as const };
    const r = await createRelease({ title: `${P}October patch`, description: "Mine wins" }, actor, { templateId: t.id });
    const row = await db.release.findUniqueOrThrow({ where: { id: r.id } });
    expect(row).toMatchObject({ templateId: t.id, description: "Mine wins", rolloutPlan: "Ring 0, then everyone" });
    const tasks = await db.workTask.findMany({ where: { releaseId: r.id }, orderBy: { sortOrder: "asc" } });
    expect(tasks.map((x) => [x.stage, x.title])).toEqual([
      ["submission", "Attach the change list"],
      ["testing", "Run the regression suite"],
      [null, "Unstaged"],
    ]);
    await expect(advanceRelease(r.id, null, actor)).rejects.toThrow(/Finish the Submission tasks/);
    await db.releaseTemplate.update({ where: { id: t.id }, data: { isActive: false } });
    await expect(createRelease({ title: `${P}refused` }, actor, { templateId: t.id })).rejects.toThrow(/no longer available/);
  });
});

describe("asset tree and bulk changes", () => {
  it("count only what the person can see, and bulk assign sends one confirmation email", async () => {
    const product = await db.product.findFirstOrThrow({ where: { name: "Standard business laptop 14-inch" }, include: { productType: true } });
    const disposed = await db.assetState.findFirstOrThrow({ where: { systemKey: "disposed" } });
    const [a, b, c] = await Promise.all([
      createAsset({ name: `${P}Laptop A`, productId: product.id }, assetActor),
      createAsset({ name: `${P}Laptop B`, productId: product.id }, assetActor),
      createAsset({ name: `${P}Laptop C`, productId: product.id, stateId: disposed.id }, assetActor),
    ]);
    const other = await createAsset({ name: `${P}Not mine`, productId: product.id }, { id: owner.id, name: owner.name, type: "user" });

    const ownTree = await assetTree(asCurrent(creator, "OWN"));
    const typeCount = ownTree.flatMap((k) => k.types).find((t) => t.id === product.productTypeId)?.count;
    expect(typeCount).toBe(3);
    expect(ownTree.find((k) => k.kind === product.productType.kind)?.count).toBe(3);

    const result = await bulkUpdateAssets(asCurrent(creator, "OWN"), [a.id, b.id, c.id, other.id, a.id], { op: "assign", userId: requesterId }, assetActor);
    expect(result).toMatchObject({ done: 2, skipped: 1 });
    expect(result.failed).toEqual([{ tag: c.tag, reason: expect.stringMatching(/disposed/) }]);
    expect(await db.asset.count({ where: { id: { in: [a.id, b.id] }, userId: requesterId } })).toBe(2);
    expect(await db.emailMessage.count({ where: { toAddresses: { has: `receiver${MARK}` }, entityType: "Asset" } })).toBe(1);
    expect(await db.assetAcknowledgement.count({ where: { assetId: { in: [a.id, b.id] }, userId: requesterId, status: "PENDING" } })).toBe(2);

    const back = await bulkUpdateAssets(asCurrent(creator, "OWN"), [a.id, b.id], { op: "return" }, assetActor);
    expect(back.done).toBe(2);
    expect(await db.assetAcknowledgement.count({ where: { assetId: { in: [a.id, b.id] }, status: "PENDING" } })).toBe(0);
  });
});

describe("consumables", () => {
  it("never go negative, keep the ledger equal to stock, and alert once per dip", async () => {
    const actor = { id: creator.id, name: creator.name, type: "user" as const };
    const c = await createConsumable({ name: `${P}Toner black`, reorderLevel: 5, unit: "cartridge" }, actor);
    await moveStock(c.id, { kind: "RECEIVE", quantity: 10 }, actor);

    const tries = await Promise.allSettled([
      moveStock(c.id, { kind: "ISSUE", quantity: 6, userId: requesterId }, actor),
      moveStock(c.id, { kind: "ISSUE", quantity: 6, userId: requesterId }, actor),
    ]);
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
    expect(String((tries.find((t) => t.status === "rejected") as PromiseRejectedResult).reason)).toMatch(/Only 4 in stock/);

    const after = await db.consumable.findUniqueOrThrow({ where: { id: c.id } });
    const ledger = await db.consumableMovement.aggregate({ where: { consumableId: c.id }, _sum: { quantity: true } });
    expect(after.quantity).toBe(4);
    expect(ledger._sum.quantity).toBe(4);
    const firstAlert = after.lowStockAlertedAt;
    expect(firstAlert).not.toBeNull();

    await moveStock(c.id, { kind: "ISSUE", quantity: 1, userId: requesterId }, actor);
    expect((await db.consumable.findUniqueOrThrow({ where: { id: c.id } })).lowStockAlertedAt?.getTime()).toBe(firstAlert!.getTime());
    await moveStock(c.id, { kind: "RECEIVE", quantity: 10 }, actor);
    expect((await db.consumable.findUniqueOrThrow({ where: { id: c.id } })).lowStockAlertedAt).toBeNull();

    await expect(moveStock(c.id, { kind: "ADJUST", quantity: 13, note: "" }, actor)).rejects.toThrow(/highlighted/);
    await expect(moveStock(c.id, { kind: "ADJUST", quantity: 13, note: "count" }, actor)).rejects.toThrow(/unchanged/);
    const adj = await moveStock(c.id, { kind: "ADJUST", quantity: 2, note: "Quarterly count" }, actor);
    expect(adj.movement).toMatchObject({ quantity: -11, balance: 2 });
    expect((await db.consumable.findUniqueOrThrow({ where: { id: c.id } })).lowStockAlertedAt).not.toBeNull();

    const req = await createRequest({ kind: "INCIDENT", subject: "P11 needs toner", requesterId }, { id: creator.id, name: creator.name, type: "user" }, { source: "console" });
    await moveStock(c.id, { kind: "ISSUE", quantity: 1, userId: requesterId, requestId: req.id }, actor);
    expect(await db.auditLog.count({ where: { entityType: "Request", entityId: req.id, action: "consumable.issued" } })).toBe(1);
    await expect(db.$executeRaw`UPDATE "Consumable" SET quantity = -1 WHERE id = ${c.id}`).rejects.toThrow();
  });
});
