// Phase 33: the side-by-side review's missing pieces, through the services.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AssetError } from "@/lib/assets/service";
import { saveLicense } from "@/lib/assets/software";
import { loadUserContext } from "@/lib/auth/user-context";
import { createChange } from "@/lib/changes/service";
import { saveContract } from "@/lib/contracts/service";
import { db } from "@/lib/db";
import { LOOKUPS, lookupSchema } from "@/lib/lookups";
import { parseLinks } from "@/lib/portal";
import { createProblem } from "@/lib/problems/service";
import { createRelease } from "@/lib/releases/service";
import { linkContract, linkRelease, unlinkContract, unlinkRelease } from "@/lib/requests/associations";
import { NOTIFICATION_EVENTS, NOTIFICATION_MODULES } from "@/lib/requests/notification-events";
import { buildListWhere, maintenanceRequestIds, parseListParams, updatedByMeIds, VIEWS, type ViewKey } from "@/lib/requests/queries";
import { createRequest, RequestError } from "@/lib/requests/service";
import { saveTask } from "@/lib/requests/service-extras";
import { addTask } from "@/lib/work/items";

const MARK = "@p33.int.test";
const P = "INTP33 ";

let tech: { id: string; name: string; type: "user" };
let requester: { id: string; name: string; type: "user" };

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
  ] as const) {
    const rows = await (delegate as typeof db.problem).findMany({ where: { title: { startsWith: P } }, select: { id: true } });
    const ids = rows.map((r) => r.id);
    await db.auditLog.deleteMany({ where: { entityType: entity, entityId: { in: ids } } });
    await db.emailMessage.deleteMany({ where: { entityType: entity, entityId: { in: ids } } });
    await (delegate as typeof db.problem).deleteMany({ where: { id: { in: ids } } });
  }
  const contracts = await db.contract.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "Contract", entityId: { in: contracts.map((c) => c.id) } } });
  await db.contract.deleteMany({ where: { id: { in: contracts.map((c) => c.id) } } });
  const licenses = await db.softwareLicense.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityType: "SoftwareLicense", entityId: { in: licenses.map((l) => l.id) } } });
  await db.softwareLicense.deleteMany({ where: { id: { in: licenses.map((l) => l.id) } } });
  await db.software.deleteMany({ where: { name: { startsWith: P } } });
  await db.product.deleteMany({ where: { name: { startsWith: P } } });
  await db.manufacturer.deleteMany({ where: { name: { startsWith: P } } });
  await db.downtimeType.deleteMany({ where: { name: { startsWith: P } } });
  await db.recordField.deleteMany({ where: { key: { startsWith: "p33_" } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P33 tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  tech = { id: t.id, name: t.name, type: "user" };
  const r = await db.user.create({ data: { email: `requester${MARK}`, name: "P33 requester", userType: "REQUESTER" } });
  requester = { id: r.id, name: r.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("request list views", () => {
  it("filters by my approvals, my updates, my pending work and maintenance", async () => {
    for (const view of ["approved_by_me", "rejected_by_me", "my_pending", "updated_by_me", "from_maintenance"]) expect(VIEWS[view as ViewKey]).toBeTruthy();
    const ctx = await loadUserContext(tech.id);
    expect(ctx).toBeTruthy();
    const params = (view: string) => parseListParams({ view });
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}VPN drops`, requesterId: requester.id }, tech);

    // Updated by me: any history line by me other than the creation.
    expect(await updatedByMeIds(tech.id)).not.toContain(r.id);
    await db.auditLog.create({ data: { actorId: tech.id, actorType: "user", action: "request.updated", entityType: "Request", entityId: r.id } });
    const updated = await updatedByMeIds(tech.id);
    expect(updated).toContain(r.id);
    const byMe = await db.request.findMany({ where: buildListWhere(ctx!, params("updated_by_me"), new Date(), { updatedIds: updated })!, select: { id: true } });
    expect(byMe.map((x) => x.id)).toContain(r.id);
    const notByMe = await db.request.findMany({ where: buildListWhere(ctx!, params("updated_by_me"), new Date(), { updatedIds: [] })!, select: { id: true } });
    expect(notByMe.map((x) => x.id)).not.toContain(r.id);

    // From maintenance: requests a schedule raised.
    expect(await maintenanceRequestIds()).not.toContain(r.id);
    await db.auditLog.create({ data: { actorType: "system", action: "maintenance.raised", entityType: "Request", entityId: r.id } });
    const fromMaintenance = await maintenanceRequestIds();
    expect(fromMaintenance).toContain(r.id);
    const raised = await db.request.findMany({ where: buildListWhere(ctx!, params("from_maintenance"), new Date(), { maintenanceIds: fromMaintenance })!, select: { id: true } });
    expect(raised.map((x) => x.id)).toContain(r.id);

    // My pending: a task of mine that is still open puts the request in the list.
    const before = await db.request.findMany({ where: buildListWhere(ctx!, params("my_pending"))!, select: { id: true } });
    expect(before.map((x) => x.id)).not.toContain(r.id);
    await saveTask(r.id, null, { title: `${P}Check the tunnel`, ownerId: tech.id }, tech);
    const pending = await db.request.findMany({ where: buildListWhere(ctx!, params("my_pending"))!, select: { id: true } });
    expect(pending.map((x) => x.id)).toContain(r.id);

    // The approval views are valid queries even with no approvals.
    for (const view of ["approved_by_me", "rejected_by_me"]) {
      const rows = await db.request.findMany({ where: buildListWhere(ctx!, params(view))!, select: { id: true } });
      expect(rows.map((x) => x.id)).not.toContain(r.id);
    }
  });
});

describe("portal navigation", () => {
  it("reads 'Label | URL' lines and drops anything that is not a web address or a page here", () => {
    const links = parseLinks(["Intranet | https://intranet.example.test", "Status page | http://status.example.test/x?y=1", "Catalog | /portal/catalog", "Bad | javascript:alert(1)", "Bad too | //evil.example", "No url", " | /portal"].join("\n"));
    expect(links).toEqual([
      { label: "Intranet", href: "https://intranet.example.test" },
      { label: "Status page", href: "http://status.example.test/x?y=1" },
      { label: "Catalog", href: "/portal/catalog" },
    ]);
    expect(parseLinks(Array.from({ length: 12 }, (_, i) => `Link ${i} | /portal/${i}`).join("\n"))).toHaveLength(10);
    expect(parseLinks("A very long label that goes on and on and on past the sixty character limit set here | /portal")[0].label).toHaveLength(60);
  });
});

describe("notification rules", () => {
  it("cover projects, solutions, the CMDB and tasks", () => {
    for (const m of ["project", "solution", "cmdb", "task"]) expect(NOTIFICATION_MODULES[m as keyof typeof NOTIFICATION_MODULES]).toBeTruthy();
    const byEvent = new Map(NOTIFICATION_EVENTS.map((e) => [e.event, e]));
    expect(byEvent.get("project.member.added")?.module).toBe("project");
    expect(byEvent.get("project.task.assigned")?.module).toBe("project");
    expect(byEvent.get("solution.pending.approvers")?.module).toBe("solution");
    expect(byEvent.get("solution.decided.author")?.module).toBe("solution");
    expect(byEvent.get("ci.updated.owner")?.module).toBe("cmdb");
    expect(byEvent.get("task.assigned.owner")?.module).toBe("task");
    // Every event has a subject and body with at least one placeholder.
    for (const e of NOTIFICATION_EVENTS) expect(`${e.subject} ${e.body}`, e.event).toMatch(/\{\{[a-z.]+\}\}/i);
  });
});

describe("request associations", () => {
  it("links releases and contracts to a request, with history on both records", async () => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}Payroll outage`, requesterId: requester.id }, tech);
    const release = await createRelease({ title: `${P}Payroll 3.0` }, tech);
    await linkRelease(r.id, release.number, tech);
    await linkRelease(r.id, release.number, tech);
    expect(await db.requestRelease.count({ where: { requestId: r.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityType: "Request", entityId: r.id, action: "request.release_linked" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityType: "Release", entityId: release.id, action: "release.request_linked" } })).toBe(1);
    await expect(linkRelease(r.id, 987_654_321, tech)).rejects.toBeInstanceOf(RequestError);

    const contract = await saveContract(null, { name: `${P}Payroll support`, startDate: new Date(), ownerId: tech.id }, tech);
    await linkContract(r.id, contract.number, tech);
    expect(await db.requestContract.count({ where: { requestId: r.id, contractId: contract.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityType: "Contract", entityId: contract.id, action: "contract.request_linked" } })).toBe(1);
    await expect(linkContract(r.id, 987_654_321, tech)).rejects.toBeInstanceOf(RequestError);

    const detail = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: { releaseLinks: { include: { release: true } }, contractLinks: { include: { contract: true } } } });
    expect(detail.releaseLinks.map((l) => l.release.title)).toEqual([`${P}Payroll 3.0`]);
    expect(detail.contractLinks.map((l) => l.contract.name)).toEqual([`${P}Payroll support`]);

    await unlinkContract(r.id, contract.id, tech);
    expect(await db.requestContract.count({ where: { requestId: r.id } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityType: "Request", entityId: r.id, action: "request.contract_unlinked" } })).toBe(1);
    await unlinkRelease(r.id, release.id, tech);
    expect(await db.requestRelease.count({ where: { requestId: r.id } })).toBe(0);
    // Unlinking again changes nothing.
    await unlinkRelease(r.id, release.id, tech);
    expect(await db.auditLog.count({ where: { entityType: "Request", entityId: r.id, action: "request.release_unlinked" } })).toBe(1);

    // A deleted release takes its associations with it.
    await linkRelease(r.id, release.number, tech);
    await db.release.delete({ where: { id: release.id } });
    expect(await db.requestRelease.count({ where: { requestId: r.id } })).toBe(0);
    await db.auditLog.deleteMany({ where: { entityId: release.id } });
  });
});

describe("Setup lookups", () => {
  it("adds downtime types, manufacturers and software categories, picked on changes, products and software", async () => {
    expect(LOOKUPS["downtime-types"].title).toBe("Downtime types");
    expect(LOOKUPS.manufacturers.title).toBe("Manufacturers");
    expect(LOOKUPS["software-categories"].title).toBe("Software categories");
    expect(LOOKUPS.products.fields.some((f) => f.name === "manufacturerId" && f.type === "ref")).toBe(true);
    expect(LOOKUPS.software.fields.map((f) => f.name)).toEqual(expect.arrayContaining(["manufacturerId", "type", "categoryId"]));
    const parsed = lookupSchema(LOOKUPS.software).safeParse({ name: `${P}Office`, type: "FREEWARE", manufacturerId: "", categoryId: "", isActive: "on" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).toMatchObject({ type: "FREEWARE", manufacturerId: null, categoryId: null });

    const downtime = await db.downtimeType.create({ data: { name: `${P}Partial` } });
    const standard = await db.changeWorkflow.findUniqueOrThrow({ where: { name: "Standard change" } });
    const { change } = await createChange({ title: `${P}Patch the file server`, workflowId: standard.id, downtimeTypeId: downtime.id }, tech, { canChooseWorkflow: true });
    const stored = await db.change.findUniqueOrThrow({ where: { id: change.id }, include: { downtimeType: true } });
    expect(stored.downtimeType?.name).toBe(`${P}Partial`);

    const maker = await db.manufacturer.create({ data: { name: `${P}Maker` } });
    const productType = await db.productType.findFirstOrThrow();
    const product = await db.product.create({ data: { name: `${P}Laptop`, productTypeId: productType.id, manufacturerId: maker.id } });
    expect((await db.product.findUniqueOrThrow({ where: { id: product.id }, include: { manufacturer: true } })).manufacturer?.name).toBe(`${P}Maker`);
    const category = await db.softwareCategory.findFirst({ orderBy: { sortOrder: "asc" } });
    const software = await db.software.create({ data: { name: `${P}Design suite`, type: "LICENSED", manufacturerId: maker.id, categoryId: category?.id ?? null } });
    expect(software.type).toBe("LICENSED");
    // Removing a manufacturer leaves its products and software in place.
    await db.manufacturer.delete({ where: { id: maker.id } });
    expect((await db.product.findUniqueOrThrow({ where: { id: product.id } })).manufacturerId).toBeNull();
    expect((await db.software.findUniqueOrThrow({ where: { id: software.id } })).manufacturerId).toBeNull();
  });
});

describe("additional fields on licences and tasks", () => {
  it("apply from the form, mandatory ones included, and never block saves that did not show them", async () => {
    await db.recordField.create({ data: { module: "LICENSE", key: "p33_renewal", label: `${P}Renewal note`, type: "TEXT", required: true } });
    await db.recordField.create({ data: { module: "TASK", key: "p33_effort", label: `${P}Effort`, type: "TEXT" } });
    const software = await db.software.create({ data: { name: `${P}Office suite` } });

    // Not from the form: the mandatory field does not get in the way.
    const plain = await saveLicense(null, { softwareId: software.id, name: `${P}Office seats`, licenseType: "VOLUME" }, tech);
    expect(plain.customFields).toEqual({});
    // From the form without the mandatory value: refused, naming the field.
    const err = await saveLicense(null, { softwareId: software.id, name: `${P}Office seats 2`, licenseType: "VOLUME" }, tech, { custom: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AssetError);
    expect(JSON.stringify((err as AssetError).fieldErrors)).toContain("p33_renewal");
    // With the value: stored, and a later edit keeps it.
    const lic = await saveLicense(null, { softwareId: software.id, name: `${P}Office seats 3`, licenseType: "VOLUME" }, tech, { custom: { p33_renewal: "Renews in March" } });
    expect(lic.customFields).toEqual({ p33_renewal: "Renews in March" });
    const edited = await saveLicense(lic.id, { softwareId: software.id, name: `${P}Office seats 3`, licenseType: "VOLUME", seats: 5 }, tech);
    expect(edited.customFields).toEqual({ p33_renewal: "Renews in March" });
    const history = await db.auditLog.findMany({ where: { entityType: "SoftwareLicense", entityId: lic.id, action: "license.updated" } });
    expect(JSON.stringify(history.map((h) => h.changes))).toContain("Seats");

    // Tasks on a request and on a problem.
    const r = await createRequest({ kind: "SERVICE_REQUEST", subject: `${P}Toner for floor 2`, requesterId: requester.id }, tech);
    const task = await saveTask(r.id, null, { title: `${P}Order toner` }, tech, { custom: { p33_effort: "2h" } });
    expect(task.customFields).toEqual({ p33_effort: "2h" });
    const problem = await createProblem({ title: `${P}Toner runs out early` }, tech);
    const workTask = await addTask({ kind: "problem", id: problem.id }, { title: `${P}Count cartridges` }, tech, { custom: { p33_effort: "1h" } });
    expect(workTask.customFields).toEqual({ p33_effort: "1h" });
    const silent = await addTask({ kind: "problem", id: problem.id }, { title: `${P}Ask the supplier` }, tech);
    expect(silent.customFields).toEqual({});
  });
});
