import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { assetWhereFor } from "./scope";
import { AssetError, createAsset, lendAsset, respondToAcknowledgement, returnAsset, returnLoan, updateAsset, type AssetActor } from "./service";

const MARK = "@as.int.test";
let tech: AssetActor;
let aliceId: string;
let bobId: string;
let productId: string;
const stateId: Record<string, string> = {};

async function cleanup() {
  const assets = await db.asset.findMany({ where: { name: { startsWith: "INTAS " } }, select: { id: true } });
  const ids = assets.map((a) => a.id);
  await db.auditLog.deleteMany({ where: { entityType: "Asset", entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Asset", entityId: { in: ids } } });
  await db.asset.updateMany({ where: { id: { in: ids } }, data: { parentId: null } });
  await db.asset.deleteMany({ where: { id: { in: ids } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const keyOf = async (id: string) => (await db.asset.findUniqueOrThrow({ where: { id }, include: { state: true } })).state.systemKey;

beforeAll(async () => {
  await cleanup();
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "AS Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  aliceId = (await db.user.create({ data: { email: `alice${MARK}`, name: "AS Alice" } })).id;
  bobId = (await db.user.create({ data: { email: `bob${MARK}`, name: "AS Bob" } })).id;
  productId = (await db.product.findFirstOrThrow({ where: { name: "Standard business laptop 14-inch" } })).id;
  for (const s of await db.assetState.findMany()) if (s.systemKey) stateId[s.systemKey] = s.id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("assets", () => {
  it("numbers tags, refuses duplicates and puts new assets in store", async () => {
    const a = await createAsset({ name: "INTAS Laptop one", productId, serialNumber: `SN-${Date.now()}` }, tech);
    const b = await createAsset({ name: "INTAS Laptop two", productId }, tech);
    expect(a.tag).toMatch(/^AST-\d+$/);
    expect(a.tag).not.toBe(b.tag);
    expect(await keyOf(a.id)).toBe("in_store");
    await expect(createAsset({ name: "INTAS Clash", productId, tag: a.tag }, tech)).rejects.toThrow(/tag/);
    await expect(createAsset({ name: "INTAS Clash", productId, serialNumber: a.serialNumber }, tech)).rejects.toThrow(/serial/);
  });

  it("assigning puts it in use and asks for acknowledgement; returning puts it back", async () => {
    const a = await createAsset({ name: "INTAS Assigned", productId }, tech);
    await updateAsset(a.id, { userId: aliceId }, tech);
    expect(await keyOf(a.id)).toBe("in_use");
    const ack = await db.assetAcknowledgement.findFirstOrThrow({ where: { assetId: a.id, status: "PENDING" } });
    expect(ack.userId).toBe(aliceId);
    expect(await db.emailMessage.count({ where: { entityType: "Asset", entityId: a.id, toAddresses: { has: `alice${MARK}` } } })).toBe(1);
    // Only the assignee may answer, once.
    await expect(respondToAcknowledgement(ack.id, bobId, true, null)).rejects.toBeInstanceOf(AssetError);
    await expect(respondToAcknowledgement(ack.id, aliceId, false, "")).rejects.toThrow(/what is wrong/);
    await respondToAcknowledgement(ack.id, aliceId, true, null);
    await expect(respondToAcknowledgement(ack.id, aliceId, true, null)).rejects.toThrow(/already/);

    await returnAsset(a.id, tech);
    expect(await keyOf(a.id)).toBe("in_store");
    const history = await db.auditLog.findFirstOrThrow({ where: { entityId: a.id, action: "asset.updated" }, orderBy: { createdAt: "desc" } });
    const changes = (history.changes as { changes: { field: string; from: string; to: string }[] }).changes;
    expect(changes.find((c) => c.field === "userId")).toMatchObject({ from: "AS Alice", to: null });
  });

  it("never assigns a disposed asset, and refuses component loops", async () => {
    const a = await createAsset({ name: "INTAS Old", productId, stateId: stateId.disposed }, tech);
    await expect(updateAsset(a.id, { userId: aliceId }, tech)).rejects.toThrow(/disposed/);
    const parent = await createAsset({ name: "INTAS Parent", productId }, tech);
    const child = await createAsset({ name: "INTAS Child", productId, parentId: parent.id }, tech);
    await expect(updateAsset(parent.id, { parentId: child.id }, tech)).rejects.toThrow(/own component/);
    await expect(updateAsset(parent.id, { parentId: parent.id }, tech)).rejects.toThrow(/part of itself/);
  });

  it("lends only in-store assets and blocks reassignment until the loan is returned", async () => {
    const a = await createAsset({ name: "INTAS Projector", productId }, tech);
    await lendAsset(a.id, bobId, new Date(Date.now() + 7 * 86_400_000), "Workshop", tech);
    expect(await keyOf(a.id)).toBe("in_use");
    await expect(lendAsset(a.id, aliceId, new Date(Date.now() + 86_400_000), null, tech)).rejects.toThrow(/unassigned/);
    await expect(updateAsset(a.id, { userId: aliceId }, tech)).rejects.toThrow(/on loan/);
    const loan = await db.assetLoan.findFirstOrThrow({ where: { assetId: a.id, returnedAt: null } });
    await returnLoan(loan.id, tech);
    expect(await keyOf(a.id)).toBe("in_store");
    expect((await db.asset.findUniqueOrThrow({ where: { id: a.id } })).userId).toBeNull();
  });

  it("scopes OWN to the assignee and treats GROUP like SITE", async () => {
    const site = await db.site.findFirstOrThrow();
    const mine = await createAsset({ name: "INTAS Mine", productId, userId: aliceId }, tech);
    const onSite = await createAsset({ name: "INTAS On site", productId, siteId: site.id }, tech);
    const other = await createAsset({ name: "INTAS Elsewhere", productId }, tech);
    const ids = [mine.id, onSite.id, other.id];
    const visible = async (scope: "OWN" | "GROUP") => {
      const where = assetWhereFor({ id: aliceId, grants: [{ module: "assets", action: "view", scope }], groupIds: [], siteIds: [site.id] }, "view")!;
      return (await db.asset.findMany({ where: { AND: [where, { id: { in: ids } }] }, select: { id: true } })).map((a) => a.id).sort();
    };
    expect(await visible("OWN")).toEqual([mine.id]);
    expect(await visible("GROUP")).toEqual([mine.id, onSite.id].sort());
  });
});
