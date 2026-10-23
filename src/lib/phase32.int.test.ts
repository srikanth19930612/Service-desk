// Phase 32: the record fields from the eighth review, end to end through the services.
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkedAssetIds } from "@/lib/assets/links";
import { AssetError, createAsset } from "@/lib/assets/service";
import { saveLicense } from "@/lib/assets/software";
import { loadUserContext } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { ConsumableError, createConsumable, listBatches, moveStock } from "@/lib/consumables";
import { autoRenewContracts, raiseContractRequests, saveContract, sendContractReminders } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { LOOKUPS } from "@/lib/lookups";
import { portalVisibleWhere } from "@/lib/portal";
import { createProblem, updateProblem } from "@/lib/problems/service";
import { projectActuals, saveProject } from "@/lib/projects/service";
import { PurchaseError, savePurchase } from "@/lib/purchases/service";
import { loadReleaseOptions } from "@/lib/releases/options";
import { createRelease, updateRelease } from "@/lib/releases/service";
import { requestWhereFor } from "@/lib/requests/scope";
import { createRequest } from "@/lib/requests/service";
import { createSolution, isPortalVisible, searchSolutions, updateSolution } from "@/lib/solutions/service";

const MARK = "@p32.int.test";
const P = "INTP32 ";

let tech: { id: string; name: string; type: "user" };
let owner: { id: string; name: string; type: "user" };
let assetA: { id: string; tag: string };
let assetB: { id: string; tag: string };
let ciId: string;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { OR: [{ requesterId: { in: uids } }, { subject: { startsWith: P } }] }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  for (const [entity, delegate] of [
    ["Problem", db.problem],
    ["Change", db.change],
    ["Release", db.release],
    ["Project", db.project],
    ["Solution", db.solution],
    ["PurchaseOrder", db.purchaseOrder],
  ] as const) {
    const rows = await (delegate as typeof db.problem).findMany({ where: { title: { startsWith: P } }, select: { id: true } });
    const ids = rows.map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: entity, entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: entity, entityId: { in: ids } } });
    await (delegate as typeof db.problem).deleteMany({ where: { id: { in: ids } } });
  }
  const contracts = await db.contract.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Contract", entityId: { in: contracts.map((c) => c.id) } } });
  await db.emailMessage.deleteMany({ where: { entityType: "Contract", entityId: { in: contracts.map((c) => c.id) } } });
  await db.softwareLicense.deleteMany({ where: { name: { startsWith: P } } });
  await db.software.deleteMany({ where: { name: { startsWith: P } } });
  await db.contract.deleteMany({ where: { id: { in: contracts.map((c) => c.id) } } });
  const consumables = await db.consumable.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.consumableMovement.deleteMany({ where: { consumableId: { in: consumables.map((c) => c.id) } } });
  await db.consumableBatch.deleteMany({ where: { consumableId: { in: consumables.map((c) => c.id) } } });
  await db.consumable.deleteMany({ where: { id: { in: consumables.map((c) => c.id) } } });
  const assets = await db.asset.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Asset", entityId: { in: assets.map((a) => a.id) } } });
  await db.asset.deleteMany({ where: { id: { in: assets.map((a) => a.id) } } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Ci", entityId: { in: cis.map((c) => c.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.ciType.deleteMany({ where: { name: { startsWith: P } } });
  await db.releaseType.deleteMany({ where: { name: { startsWith: P } } });
  await db.changeReason.deleteMany({ where: { name: { startsWith: P } } });
  await db.costCenter.deleteMany({ where: { name: { startsWith: P } } });
  await db.glCode.deleteMany({ where: { name: { startsWith: P } } });
  await db.userGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = async (n: string, data: Record<string, unknown> = {}) => {
    const u = await db.user.create({ data: { email: `${n}${MARK}`, name: `P32 ${n}`, userType: "TECHNICIAN", ...data } });
    return { id: u.id, name: u.name, type: "user" as const };
  };
  tech = await mk("tech");
  owner = await mk("owner");
  const productId = (await db.product.findFirstOrThrow({ where: { name: "Standard business laptop 14-inch" } })).id;
  assetA = await createAsset({ name: `${P}Laptop A`, productId }, tech);
  assetB = await createAsset({ name: `${P}Laptop B`, productId }, tech);
  const type = await db.ciType.create({ data: { name: `${P}Service` } });
  ciId = (await db.ci.create({ data: { name: `${P}Payroll service`, ciTypeId: type.id } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("assets and CIs involved", () => {
  it("problems keep the assets and CIs involved, and the history says what changed", async () => {
    const p = await createProblem({ title: `${P}Wi-Fi drops`, assetIds: [assetA.id, assetB.id], ciIds: [ciId] }, tech);
    expect((await linkedAssetIds("problem", p.id)).sort()).toEqual([assetA.id, assetB.id].sort());
    expect(await db.problemCi.count({ where: { problemId: p.id } })).toBe(1);
    await updateProblem(p.id, { assetIds: [assetB.id], ciIds: [] }, tech);
    expect(await linkedAssetIds("problem", p.id)).toEqual([assetB.id]);
    expect(await db.problemCi.count({ where: { problemId: p.id } })).toBe(0);
    const history = await db.auditLog.findMany({ where: { entityType: "Problem", entityId: p.id, action: "problem.updated" } });
    const text = JSON.stringify(history.map((h) => h.changes));
    expect(text).toContain("Assets involved");
    expect(text).toContain(assetA.tag);
    expect(text).toContain("CIs involved");
    // Setting the same list again is not a change.
    const before = await db.auditLog.count({ where: { entityType: "Problem", entityId: p.id } });
    await updateProblem(p.id, { assetIds: [assetB.id] }, tech);
    expect(await db.auditLog.count({ where: { entityType: "Problem", entityId: p.id } })).toBe(before);
  });

  it("changes take a change approver next to the other roles, plus assets", async () => {
    const standard = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } });
    const { change } = await createChange({ title: `${P}Replace switch`, workflowId: standard.id, approverId: owner.id, assetIds: [assetA.id] }, tech, { canChooseWorkflow: true });
    expect(change.approverId).toBe(owner.id);
    expect(await linkedAssetIds("change", change.id)).toEqual([assetA.id]);
    const withApprover = await db.change.findUniqueOrThrow({ where: { id: change.id }, include: { approver: true } });
    expect(withApprover.approver?.name).toBe(owner.name);
  });

  it("releases take a type, impact, urgency, classification, reason, assets and CIs", async () => {
    const type = await db.releaseType.create({ data: { name: `${P}Minor` } });
    const reason = await db.changeReason.create({ data: { name: `${P}Fix a defect` } });
    const impact = await db.impact.findFirstOrThrow();
    const urgency = await db.urgency.findFirstOrThrow();
    const r = await createRelease({ title: `${P}Payroll 2.1`, typeId: type.id, impactId: impact.id, urgencyId: urgency.id, reasonId: reason.id, assetIds: [assetB.id], ciIds: [ciId] }, tech);
    expect([r.typeId, r.impactId, r.urgencyId, r.reasonId]).toEqual([type.id, impact.id, urgency.id, reason.id]);
    expect(await linkedAssetIds("release", r.id)).toEqual([assetB.id]);
    expect(await db.releaseCi.count({ where: { releaseId: r.id } })).toBe(1);
    await updateRelease(r.id, { ciIds: [], typeId: null }, tech);
    expect(await db.releaseCi.count({ where: { releaseId: r.id } })).toBe(0);
    expect((await db.release.findUniqueOrThrow({ where: { id: r.id } })).typeId).toBeNull();
    const options = await loadReleaseOptions();
    expect(options.releaseType.some((t) => t.value === type.id)).toBe(true);
    expect(options.changeReason.some((x) => x.value === reason.id)).toBe(true);
    expect(LOOKUPS["release-types"].title).toBe("Release types");
  });
});

describe("projects, purchase orders and contracts", () => {
  it("projects carry the manager's % completed and projected end, and sum their time entries", async () => {
    const p = await saveProject(null, { title: `${P}Laptop refresh`, percentComplete: 40, projectedEnd: new Date("2026-12-31T00:00:00Z") }, tech);
    expect(p.percentComplete).toBe(40);
    expect(p.projectedEnd?.toISOString().slice(0, 10)).toBe("2026-12-31");
    await db.timeEntry.create({ data: { projectId: p.id, technicianId: tech.id, minutes: 90, cost: 50 } });
    await db.timeEntry.create({ data: { projectId: p.id, technicianId: tech.id, minutes: 30, cost: 12.5 } });
    expect(await projectActuals(p.id)).toEqual({ hours: 2, cost: 62.5 });
    await expect(saveProject(p.id, { title: p.title, percentComplete: 140 }, tech)).rejects.toThrow();
  });

  it("purchase orders take an owner, a currency and a cost center and GL code per line", async () => {
    const cc = await db.costCenter.create({ data: { name: `${P}IT` } });
    const gl = await db.glCode.create({ data: { name: `${P}6100` } });
    // Orders pick the base currency or a listed one (Phase 82): list EUR for this order.
    const listed = (await getSetting("operations")).currency === "EUR" || (await db.currency.count({ where: { code: "EUR" } })) > 0;
    if (!listed) await db.currency.create({ data: { code: "EUR", name: "Euro", symbol: "€", exchangeRate: 0.011 } });
    const po = await savePurchase(
      null,
      { title: `${P}Monitors`, ownerId: owner.id, currency: "eur", lines: [{ description: "Monitor", quantity: 2, unitPrice: 100, costCenterId: cc.id, glCodeId: gl.id }] },
      tech,
    );
    expect(po.ownerId).toBe(owner.id);
    expect(po.currency).toBe("EUR");
    const line = await db.purchaseLine.findFirstOrThrow({ where: { orderId: po.id } });
    expect([line.costCenterId, line.glCodeId]).toEqual([cc.id, gl.id]);
    await expect(savePurchase(null, { title: `${P}Bad currency`, currency: "EURO", lines: [] }, tech)).rejects.toBeInstanceOf(PurchaseError);
    if (!listed) await db.currency.deleteMany({ where: { code: "EUR" } });
  });

  it("contracts remind outside addresses, raise a request before the end and renew themselves", async () => {
    const inFive = new Date(Date.now() + 5 * 86_400_000);
    const c = await saveContract(
      null,
      { name: `${P}Support`, startDate: new Date(Date.now() - 30 * 86_400_000), endDate: inFive, ownerId: owner.id, emailsToNotify: ["vendor@example.test"], requestBeforeDays: 10, autoRenew: true, prolongationMonths: 12 },
      tech,
    );
    expect(c.emailsToNotify).toEqual(["vendor@example.test"]);
    await sendContractReminders();
    expect(await db.emailMessage.count({ where: { entityType: "Contract", entityId: c.id, toAddresses: { has: "vendor@example.test" } } })).toBe(1);

    await raiseContractRequests();
    const raised = await db.request.findMany({ where: { requesterId: owner.id, subject: { contains: `${P}Support` } } });
    expect(raised).toHaveLength(1);
    expect(raised[0].kind).toBe("SERVICE_REQUEST");
    expect((await db.contract.findUniqueOrThrow({ where: { id: c.id } })).requestedForEnd?.getTime()).toBe(inFive.getTime());
    // Once per end date.
    await raiseContractRequests();
    expect(await db.request.count({ where: { requesterId: owner.id, subject: { contains: `${P}Support` } } })).toBe(1);

    const ended = await saveContract(
      null,
      { name: `${P}Expired hosting`, startDate: new Date(Date.now() - 400 * 86_400_000), endDate: new Date(Date.now() - 2 * 86_400_000), ownerId: owner.id, autoRenew: true, prolongationMonths: 6 },
      tech,
    );
    await autoRenewContracts();
    const renewed = await db.contract.findFirstOrThrow({ where: { renewedFromId: ended.id } });
    expect(renewed.autoRenew).toBe(true);
    expect(renewed.prolongationMonths).toBe(6);
    expect(renewed.endDate?.getTime()).toBe(DateTime.fromJSDate(ended.endDate!, { zone: "utc" }).plus({ months: 6 }).toJSDate().getTime());
    // Renewed once: the renewal itself has not ended.
    await autoRenewContracts();
    expect(await db.contract.count({ where: { name: `${P}Expired hosting` } })).toBe(2);

    await expect(saveContract(null, { name: `${P}No period`, startDate: new Date(), endDate: inFive, autoRenew: true }, tech)).rejects.toMatchObject({
      fieldErrors: { prolongationMonths: expect.any(Array) },
    });
  });

  it("software licences sit under a contract", async () => {
    const contract = await saveContract(null, { name: `${P}Office agreement`, startDate: new Date(), ownerId: owner.id }, tech);
    const sw = await db.software.create({ data: { name: `${P}Office` } });
    const lic = await saveLicense(null, { softwareId: sw.id, name: `${P}Office licence`, licenseType: "VOLUME", contractId: contract.id }, tech);
    expect(lic.contractId).toBe(contract.id);
    await expect(saveLicense(null, { softwareId: sw.id, name: `${P}Bad licence`, licenseType: "VOLUME", contractId: "no-such-contract" }, tech)).rejects.toBeInstanceOf(AssetError);
  });
});

describe("people, solutions and consumables", () => {
  it("a manager allowed to see direct reports' requests reads them, in the console scope and the portal", async () => {
    const manager = await db.user.create({ data: { email: `mgr${MARK}`, name: "P32 Manager", firstName: "Mina", lastName: "Manager", isVip: true, seesReporteeRequests: true } });
    const report = await db.user.create({ data: { email: `rep${MARK}`, name: "P32 Report", reportingToId: manager.id } });
    const other = await db.user.create({ data: { email: `oth${MARK}`, name: "P32 Other" } });
    const r1 = await createRequest({ kind: "INCIDENT", subject: `${P}report's laptop`, requesterId: report.id }, { id: report.id, name: report.name, type: "user" });
    const r2 = await createRequest({ kind: "INCIDENT", subject: `${P}other's laptop`, requesterId: other.id }, { id: other.id, name: other.name, type: "user" });

    const ctx = await loadUserContext(manager.id);
    expect(ctx?.reporteeIds).toEqual([report.id]);
    expect((await loadUserContext(other.id))?.reporteeIds).toEqual([]);

    const scoped = { id: manager.id, grants: [{ module: "requests", action: "view", scope: "OWN" as const }], groupIds: [], siteIds: [], reporteeIds: [report.id] };
    const sees = async (action: string, id: string) => {
      const where = requestWhereFor(scoped, action);
      return where ? db.request.count({ where: { AND: [where, { id }] } }) : 0;
    };
    expect(await sees("view", r1.id)).toBe(1);
    expect(await sees("view", r2.id)).toBe(0);
    // Reading only: editing stays with the requester and the technicians.
    expect(await sees("edit", r1.id)).toBe(0);

    const portal = await portalVisibleWhere(manager.id);
    expect(await db.request.count({ where: { AND: [portal, { id: r1.id }] } })).toBe(1);
    expect(await db.request.count({ where: { AND: [portal, { id: r2.id }] } })).toBe(0);
  });

  it("solutions keep internal comments out of the versions and can be limited to user groups", async () => {
    const group = await db.userGroup.create({ data: { name: `${P}Finance` } });
    const s = await createSolution({ title: `${P}Expense claims`, content: "File them by Friday.", isPublic: true, internalComments: "Check with payroll first." }, tech, {
      submit: true,
      canApprove: true,
      userGroupIds: [group.id],
    });
    expect(s.internalComments).toBe("Check with payroll first.");
    expect(s.userGroupIds).toEqual([group.id]);
    expect(isPortalVisible(s, [group.id])).toBe(true);
    expect(isPortalVisible(s, [])).toBe(false);
    expect(isPortalVisible(s)).toBe(false);
    const inGroup = await searchSolutions({ publicOnly: true, limit: 100, viewerGroupIds: [group.id] });
    expect(inGroup.hits.some((h) => h.id === s.id)).toBe(true);
    const outside = await searchSolutions({ publicOnly: true, limit: 100 });
    expect(outside.hits.some((h) => h.id === s.id)).toBe(false);

    const revisions = await db.solutionRevision.count({ where: { solutionId: s.id } });
    await updateSolution(s.id, { title: s.title, content: s.content, isPublic: true, internalComments: "Payroll confirmed." }, tech, { submit: true, canApprove: true });
    expect((await db.solution.findUniqueOrThrow({ where: { id: s.id } })).internalComments).toBe("Payroll confirmed.");
    expect(await db.solutionRevision.count({ where: { solutionId: s.id } })).toBe(revisions);
  });

  it("consumables that track batches receive and issue stock per lot, earliest expiry first", async () => {
    const c = await createConsumable({ name: `${P}Toner`, trackBatches: true, barcode: "TN-1", location: "Store B" }, tech);
    expect([c.trackBatches, c.barcode, c.location]).toEqual([true, "TN-1", "Store B"]);
    await expect(moveStock(c.id, { kind: "RECEIVE", quantity: 5 }, tech)).rejects.toMatchObject({ fieldErrors: { lot: expect.any(Array) } });
    await moveStock(c.id, { kind: "RECEIVE", quantity: 5, lot: "A1", expiresAt: new Date("2027-06-01") }, tech);
    await moveStock(c.id, { kind: "RECEIVE", quantity: 3, lot: "B2", expiresAt: new Date("2027-01-01") }, tech);
    const { consumable, movement } = await moveStock(c.id, { kind: "ISSUE", quantity: 4, userId: owner.id }, tech);
    expect(consumable.quantity).toBe(4);
    expect(movement.note).toBe("Lots B2, A1");
    expect((await listBatches(c.id)).map((b) => [b.lot, b.quantity])).toEqual([
      ["B2", 0],
      ["A1", 4],
    ]);
    await expect(moveStock(c.id, { kind: "ISSUE", quantity: 10, userId: owner.id, lot: "A1" }, tech)).rejects.toBeInstanceOf(ConsumableError);
    const fromLot = await moveStock(c.id, { kind: "ISSUE", quantity: 1, userId: owner.id, lot: "A1" }, tech);
    expect(fromLot.movement.note).toBe("Lot A1");
    // A recount corrects the total without touching the lots.
    await moveStock(c.id, { kind: "ADJUST", quantity: 2, note: "Shelf count" }, tech);
    expect((await listBatches(c.id)).find((b) => b.lot === "A1")?.quantity).toBe(3);
  });
});
