import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyImport, validateImport } from "@/lib/assets/import";
import { createAsset, type AssetActor } from "@/lib/assets/service";
import { allocateSeat, complianceReport, recordInstallation, saveLicense } from "@/lib/assets/software";
import { db } from "@/lib/db";
import { addRelationship, CmdbError, createCiForAsset, impactAnalysis, retireCi, saveCi } from "./service";

const MARK = "@cmdb.int.test";
let actor: AssetActor;
let productId: string;
let softwareId: string;
let ciType: string;
let dependsOn: string;
let admin: { id: string; grants: { module: string; action: string; scope: "ALL" }[]; groupIds: string[]; siteIds: string[] };

async function cleanup() {
  const assets = await db.asset.findMany({ where: { name: { startsWith: "INTCM " } }, select: { id: true } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: "INTCM " } }, select: { id: true } });
  const lic = await db.softwareLicense.findMany({ where: { name: { startsWith: "INTCM " } }, select: { id: true } });
  const ids = [...assets, ...cis, ...lic].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: ids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: ids } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.softwareLicense.deleteMany({ where: { id: { in: lic.map((l) => l.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.software.deleteMany({ where: { name: { startsWith: "INTCM " } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "CM Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
  admin = { id: u.id, grants: [{ module: "assets", action: "edit", scope: "ALL" }], groupIds: [], siteIds: [] };
  productId = (await db.product.findFirstOrThrow({ where: { name: "Rack server 2U" } })).id;
  softwareId = (await db.software.create({ data: { name: "INTCM Database engine" } })).id;
  ciType = (await db.ciType.findFirstOrThrow({ where: { name: "Server CI" } })).id;
  dependsOn = (await db.relationshipType.findFirstOrThrow({ where: { name: "depends on" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("licences", () => {
  it("never writes the key to history and stops at the seat count", async () => {
    const lic = await saveLicense(null, { softwareId, name: "INTCM Two seats", licenseType: "PER_SEAT", seats: 2, licenseKey: "SECRET-KEY-1234" }, actor);
    await saveLicense(lic.id, { softwareId, name: "INTCM Two seats", licenseType: "PER_SEAT", seats: 2, licenseKey: "SECRET-KEY-9999" }, actor);
    // An empty key keeps the stored one.
    await saveLicense(lic.id, { softwareId, name: "INTCM Two seats", licenseType: "PER_SEAT", seats: 2, licenseKey: null }, actor);
    expect((await db.softwareLicense.findUniqueOrThrow({ where: { id: lic.id } })).licenseKey).toBe("SECRET-KEY-9999");
    const history = JSON.stringify(await db.auditLog.findMany({ where: { entityId: lic.id } }));
    expect(history).not.toContain("SECRET");
    expect(history).toContain("Licence key changed");

    const a = await createAsset({ name: "INTCM Box A", productId }, actor);
    const b = await createAsset({ name: "INTCM Box B", productId }, actor);
    const c = await createAsset({ name: "INTCM Box C", productId }, actor);
    await allocateSeat(lic.id, { assetId: a.id }, actor);
    await expect(allocateSeat(lic.id, { assetId: a.id }, actor)).rejects.toThrow(/already has a seat/);
    await allocateSeat(lic.id, { assetId: b.id }, actor);
    await expect(allocateSeat(lic.id, { assetId: c.id }, actor)).rejects.toThrow(/Every seat/);
    await expect(saveLicense(lic.id, { softwareId, name: "INTCM Two seats", licenseType: "PER_SEAT", seats: 1 }, actor)).rejects.toThrow(/seats are in use/);

    for (const x of [a, b, c]) await recordInstallation(x.id, softwareId, "1.0", actor);
    const row = (await complianceReport()).find((r) => r.id === softwareId)!;
    expect(row).toMatchObject({ seats: 2, allocated: 2, installed: 3, status: "UNDER_LICENSED" });
  });
});

describe("CMDB", () => {
  it("adds an asset to the CMDB once and traces impact through relationships", async () => {
    const server = await createAsset({ name: "INTCM Host", productId, hostname: "INTCM host01" }, actor);
    const hostCi = await createCiForAsset(server.id, ciType, actor);
    expect(hostCi.name).toBe("INTCM host01");
    await expect(createCiForAsset(server.id, ciType, actor)).rejects.toBeInstanceOf(CmdbError);
    const db1 = await saveCi(null, { name: "INTCM Orders DB", ciTypeId: ciType }, actor);
    const app = await saveCi(null, { name: "INTCM Orders app", ciTypeId: ciType }, actor);
    await addRelationship(db1.id, hostCi.id, dependsOn, actor);
    await addRelationship(app.id, db1.id, dependsOn, actor);
    await addRelationship(hostCi.id, app.id, dependsOn, actor); // a cycle
    await expect(addRelationship(app.id, db1.id, dependsOn, actor)).rejects.toThrow(/already exists/);
    await expect(addRelationship(app.id, app.id, dependsOn, actor)).rejects.toThrow(/itself/);
    const { impacted } = await impactAnalysis([hostCi.id]);
    expect(impacted.map((i) => [i.ci.name, i.depth])).toEqual([
      ["INTCM Orders DB", 1],
      ["INTCM Orders app", 2],
    ]);
    // Deleting the CI frees the asset for a new one.
    await retireCi(hostCi.id, actor);
    const again = await createCiForAsset(server.id, ciType, actor);
    expect(again.id).not.toBe(hostCi.id);
  });
});

describe("asset import", () => {
  it("reports every bad row without writing, then writes all rows at once", async () => {
    const bad = await validateImport(
      'Name,Product,Tag,User email,Purchase date\n"INTCM Imported 1",Rack server 2U,INTCM-T1,,2026-01-31\nINTCM Imported 2,No such product,INTCM-T1,nobody@nowhere.test,31/01/2026\n',
      admin,
    );
    expect(bad.rows[0].errors).toEqual([]);
    const errors = bad.rows[1].errors.join(" ");
    for (const part of [/Unknown product/, /appears twice/, /No active user/, /2026-01-31/]) expect(errors).toMatch(part);
    await expect(applyImport(bad.rows, actor)).rejects.toThrow(/Fix the rows/);
    expect(await db.asset.count({ where: { name: { startsWith: "INTCM Imported" } } })).toBe(0);

    const good = await validateImport("Name,Product,Tag\nINTCM Imported 1,Rack server 2U,INTCM-T1\nINTCM Imported 2,Rack server 2U,\n", admin);
    expect(await applyImport(good.rows, actor)).toEqual({ created: 2, updated: 0 });
    const again = await validateImport("Name,Product,Tag\nINTCM Imported 1 renamed,Rack server 2U,INTCM-T1\n", admin);
    expect(again.rows[0].existingId).not.toBeNull();
    expect(await applyImport(again.rows, actor)).toEqual({ created: 0, updated: 1 });
    expect((await db.asset.findUniqueOrThrow({ where: { tag: "INTCM-T1" } })).name).toBe("INTCM Imported 1 renamed");
  });

  it("changes only filled-in cells on update and respects the importer's edit scope", async () => {
    const alice = await db.user.create({ data: { email: `alice${MARK}`, name: "CM Alice" } });
    const site = await db.site.findFirstOrThrow();
    const a = await createAsset({ name: "INTCM Kept", productId, tag: "INTCM-T9", serialNumber: `INTCM-SN-${Date.now()}`, userId: alice.id, siteId: site.id }, actor);
    const rows = await validateImport("Name,Product,Tag,Site,User email\nINTCM Kept renamed,,INTCM-T9,,\n", admin);
    expect(rows.rows[0].errors).toEqual([]);
    await applyImport(rows.rows, actor);
    const after = await db.asset.findUniqueOrThrow({ where: { id: a.id }, include: { state: true } });
    expect(after).toMatchObject({ name: "INTCM Kept renamed", userId: alice.id, siteId: site.id, serialNumber: a.serialNumber, productId });
    expect(after.state.systemKey).toBe("in_use");
    // Someone who may edit only their own assets cannot overwrite this one by tag.
    const own = { id: "someone-else", grants: [{ module: "assets", action: "edit", scope: "OWN" as const }], groupIds: [], siteIds: [] };
    const blocked = await validateImport("Name,Product,Tag\nINTCM Hijack,Rack server 2U,INTCM-T9\n", own);
    expect(blocked.rows[0].errors.join(" ")).toMatch(/cannot edit/);
  });
});
