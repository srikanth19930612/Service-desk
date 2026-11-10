// Phase 83: software licence details from the reference (organisation licence, site, purchased
// for, renewal type) and downgrade rights, which let a licence cover other titles' installations.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDowngrade, complianceReport, removeDowngrade, saveLicense } from "@/lib/assets/software";
import { AssetError, type AssetActor } from "@/lib/assets/service";
import { db } from "@/lib/db";

const MARK = "@p83.int.test";
const P = "INTP83 ";
let tech: AssetActor;
const sw: Record<string, string> = {};
let siteId = "";
let departmentId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const lics = await db.softwareLicense.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const assets = await db.asset.findMany({ where: { tag: { startsWith: "INTP83-" } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: [...lics.map((l) => l.id), ...assets.map((a) => a.id)] } } });
  await db.softwareLicense.deleteMany({ where: { id: { in: lics.map((l) => l.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  await db.software.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

/** `n` assets with `title` installed. */
async function install(title: string, n: number, from: number) {
  const product = await db.product.findFirstOrThrow();
  const state = await db.assetState.findUniqueOrThrow({ where: { systemKey: "in_store" } });
  for (let i = 0; i < n; i++) {
    const a = await db.asset.create({ data: { name: `${P}PC`, tag: `INTP83-${from + i}`, productId: product.id, stateId: state.id } });
    await db.softwareInstallation.create({ data: { softwareId: sw[title], assetId: a.id } });
  }
}

const row = async (title: string) => (await complianceReport()).find((r) => r.id === sw[title])!;

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P83 Tech", userType: "TECHNICIAN" } });
  tech = { id: u.id, name: u.name, type: "user" };
  for (const t of ["Office 2024", "Office 2021", "Office 2019", "Visio"]) sw[t] = (await db.software.create({ data: { name: `${P}${t}` } })).id;
  siteId = (await db.site.create({ data: { name: `${P}HQ` } })).id;
  departmentId = (await db.department.create({ data: { name: `${P}Finance` } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("licence details", () => {
  it("keeps the site, department and renewal type, and drops the site of an organisation licence", async () => {
    const lic = await saveLicense(null, { softwareId: sw["Visio"], name: `${P}Visio`, seats: 1, siteId, departmentId, renewalType: "ANNUAL" }, tech);
    expect(lic).toMatchObject({ siteId, departmentId, renewalType: "ANNUAL", isOrganization: false });
    const org = await saveLicense(lic.id, { softwareId: sw["Visio"], name: `${P}Visio`, seats: 1, isOrganization: true, siteId, departmentId, renewalType: "MONTHLY" }, tech);
    expect(org).toMatchObject({ isOrganization: true, siteId: null, renewalType: "MONTHLY" });
    const history = await db.auditLog.findFirst({ where: { entityId: lic.id, action: "license.updated" } });
    expect(JSON.stringify(history?.changes)).toContain("Organisation licence");
  });
});

describe("downgrade rights", () => {
  it("are other titles only, once each, with a key that stays out of history", async () => {
    const lic = await saveLicense(null, { softwareId: sw["Office 2024"], name: `${P}Office 2024`, seats: 5 }, tech);
    await expect(addDowngrade(lic.id, sw["Office 2024"], null, tech)).rejects.toBeInstanceOf(AssetError);
    await addDowngrade(lic.id, sw["Office 2021"], "AAAA-BBBB", tech);
    await expect(addDowngrade(lic.id, sw["Office 2021"], null, tech)).rejects.toThrow(/already listed/);
    const audit = await db.auditLog.findFirst({ where: { entityId: lic.id, action: "license.downgrade_added" } });
    expect(JSON.stringify(audit?.changes)).not.toContain("AAAA");
  });

  it("cover other titles' installations with the seats their own title leaves free, never twice", async () => {
    const lic = await db.softwareLicense.findFirstOrThrow({ where: { name: `${P}Office 2024` } });
    await addDowngrade(lic.id, sw["Office 2019"], null, tech);
    // 5 seats: 2024 uses 2, leaving 3 for 2021 (needs 2) and then 2019 (needs 3, gets 1).
    await install("Office 2024", 2, 1);
    await install("Office 2021", 2, 10);
    await install("Office 2019", 3, 20);
    expect(await row("Office 2024")).toMatchObject({ installed: 2, covered: 0, seats: 5 });
    expect(await row("Office 2021")).toMatchObject({ installed: 2, covered: 2, status: "OK" });
    expect(await row("Office 2019")).toMatchObject({ installed: 3, covered: 1, status: "NO_LICENCE" });

    // Without the right, 2021's installations have no licence.
    const right = await db.licenseDowngrade.findFirstOrThrow({ where: { licenseId: lic.id, softwareId: sw["Office 2021"] } });
    await removeDowngrade(right.id, tech);
    expect(await row("Office 2021")).toMatchObject({ covered: 0, status: "NO_LICENCE" });
    expect(await row("Office 2019")).toMatchObject({ covered: 3, status: "OK" });

    // An expired licence covers nothing.
    await db.softwareLicense.update({ where: { id: lic.id }, data: { expiresAt: new Date("2020-01-01") } });
    expect(await row("Office 2019")).toMatchObject({ covered: 0, status: "NO_LICENCE" });
  });
});
