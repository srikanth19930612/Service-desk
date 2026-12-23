// Phase 423: service contracts held with customers, against the database. A request falls under
// the contract in force for its customer and site; the SLAs a contract names come first for its
// requests and are kept from every other request; visits are planned, done and planned again;
// a renewal follows on the day after; nothing with requests or work under it is deleted.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteCustomer, saveCustomer } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { evaluateCriteria } from "@/lib/requests/criteria";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import {
  cancelServiceContract,
  contractForRequest,
  deleteServiceContract,
  markVisitDone,
  reinstateServiceContract,
  removeVisit,
  renewServiceContract,
  reopenVisit,
  saveServiceContract,
  saveVisit,
  sendServiceContractReminders,
  serviceContractWhereFor,
  type ServiceContractInput,
} from "@/lib/service-contracts/service";
import { DAY_MS, isoDay } from "@/lib/service-contracts/terms";

const MARK = "p423.int.test";
const P = "INTP423 ";
let admin: Actor;
let n = 0;
const today = new Date(`${isoDay(new Date())}T00:00:00Z`);
const day = (offset: number) => new Date(today.getTime() + offset * DAY_MS);

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: `@${MARK}` } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const cids = (await db.customer.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  const kids = (await db.serviceContract.findMany({ where: { customerId: { in: cids } }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...cids, ...kids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...rids, ...kids] } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.serviceContract.deleteMany({ where: { id: { in: kids } } });
  await db.sla.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.customer.deleteMany({ where: { id: { in: cids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `admin@${MARK}`, name: "P423 Admin", userType: "TECHNICIAN" } });
  admin = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

/** A customer with two sites and one requester. */
async function world() {
  const k = ++n;
  const [a, b] = await Promise.all([db.site.create({ data: { name: `${P}Site ${k}A` } }), db.site.create({ data: { name: `${P}Site ${k}B` } })]);
  const saved = await saveCustomer(admin.id!, null, { name: `${P}Customer ${k}`, isActive: true, domains: [], siteIds: [a.id, b.id] });
  if ("error" in saved) throw new Error(JSON.stringify(saved.fieldErrors));
  const requester = await db.user.create({ data: { email: `r${k}@${MARK}`, name: `P423 Requester ${k}`, customerId: saved.id } });
  return { customerId: saved.id, a: a.id, b: b.id, requesterId: requester.id };
}
const terms = (customerId: string, extra: Partial<ServiceContractInput> = {}): ServiceContractInput => ({
  name: `${P}AMC ${++n}`,
  kind: "AMC",
  customerId,
  startDate: day(-30),
  endDate: day(334),
  visitsPerYear: 0,
  allSites: true,
  siteIds: [],
  slaIds: [],
  notifyDaysBefore: 60,
  ...extra,
});
const contract = async (customerId: string, extra: Partial<ServiceContractInput> = {}) => {
  const r = await saveServiceContract(admin.id!, null, terms(customerId, extra));
  if ("error" in r) throw new Error(JSON.stringify(r.fieldErrors));
  return r.id;
};
const raise = async (subject: string, requesterId: string, extra: object = {}) => {
  const made = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId, ...extra } as never, admin, { source: "console" });
  return db.request.findUniqueOrThrow({ where: { id: made.id } });
};
const refusedField = (r: object) => ("fieldErrors" in r && r.fieldErrors ? Object.keys(r.fieldErrors as object)[0] : "error" in r ? "error" : null);

describe("a service contract", () => {
  it("is saved with its number, its sites and its visit plan, and refuses terms that make no sense", async () => {
    const w = await world();
    const other = await world();
    const id = await contract(w.customerId, { allSites: false, siteIds: [w.a], visitsPerYear: 4, value: "125000.5" });
    const c = await db.serviceContract.findUniqueOrThrow({ where: { id }, include: { sites: true, visits: { orderBy: { plannedFor: "asc" } } } });
    expect(c.number).toBeGreaterThan(0);
    expect(c.value?.toString()).toBe("125000.5");
    // Nobody chosen and no account manager: whoever made it looks after it.
    expect(c.ownerId).toBe(admin.id);
    expect(c.sites.map((s) => s.siteId)).toEqual([w.a]);
    // One covered site: the visits are at it. Four a year over a year: four, inside the term.
    expect(c.visits).toHaveLength(4);
    expect(c.visits.every((v) => v.siteId === w.a && v.plannedFor >= c.startDate && v.plannedFor <= c.endDate)).toBe(true);

    expect(refusedField(await saveServiceContract(admin.id!, null, terms(w.customerId, { endDate: day(-31) })))).toBe("endDate");
    expect(refusedField(await saveServiceContract(admin.id!, null, terms(w.customerId, { allSites: false, siteIds: [] })))).toBe("siteIds");
    // A site of another customer is not this customer's to cover.
    expect(refusedField(await saveServiceContract(admin.id!, null, terms(w.customerId, { allSites: false, siteIds: [other.a] })))).toBe("siteIds");
    expect(refusedField(await saveServiceContract(admin.id!, null, terms(w.customerId, { value: "-5" })))).toBe("value");
    expect(refusedField(await saveServiceContract(admin.id!, null, terms("nobody")))).toBe("customerId");
  });

  it("is seen by those who hold the contracts right: all of them, or their own", async () => {
    const grants = (scope: "ALL" | "OWN") => ({ id: "someone", grants: [{ module: "contracts", action: "view", scope }], groupIds: [], siteIds: [] }) as never;
    expect(serviceContractWhereFor(grants("ALL"), "view")).toEqual({});
    expect(serviceContractWhereFor(grants("OWN"), "view")).toEqual({ OR: [{ ownerId: "someone" }, { createdById: "someone" }] });
    expect(serviceContractWhereFor(grants("ALL"), "edit")).toBeNull();
  });
});

describe("the contract a request falls under", () => {
  it("is the one in force for its customer and site; a contract that lists the site comes first", async () => {
    const w = await world();
    const onlyA = await contract(w.customerId, { allSites: false, siteIds: [w.a] });
    // Site B is not covered by anything yet.
    expect((await raise("at B, no cover", w.requesterId, { siteId: w.b })).serviceContractId).toBeNull();
    const everywhere = await contract(w.customerId);
    expect((await raise("at A", w.requesterId, { siteId: w.a })).serviceContractId).toBe(onlyA);
    expect((await raise("at B", w.requesterId, { siteId: w.b })).serviceContractId).toBe(everywhere);
    expect((await raise("no site", w.requesterId)).serviceContractId).toBe(everywhere);

    // Outside the term, and from the moment it is cancelled, it covers nothing.
    expect(await contractForRequest(db, w.customerId, w.a, day(-32))).toBeNull();
    expect(await contractForRequest(db, w.customerId, w.a, day(336))).toBeNull();
    expect(await contractForRequest(db, w.customerId, w.a, day(0))).toBe(onlyA);
    await cancelServiceContract(admin.id!, onlyA, "lost the tender");
    expect(await contractForRequest(db, w.customerId, w.a, new Date(Date.now() + 1000))).toBe(everywhere);
    await reinstateServiceContract(admin.id!, onlyA);
    expect(await contractForRequest(db, w.customerId, w.a, new Date())).toBe(onlyA);
    // Another customer's request is under none of them.
    const other = await world();
    expect((await raise("someone else", other.requesterId, { siteId: other.a })).serviceContractId).toBeNull();
    // Conditions can test it.
    expect(evaluateCriteria({ match: "all", conditions: [{ field: "serviceContractId", operator: "is", value: [onlyA] }] }, { serviceContractId: onlyA })).toBe(true);
  });

  it("follows the request to a new site, with its SLA, and the change is in the history", async () => {
    const w = await world();
    // First in the order and with no conditions: without the contract rule it would match everything.
    const sla = await db.sla.create({ data: { name: `${P}Gold ${++n}`, kind: "INCIDENT", resolutionMinutes: 240, responseMinutes: 30, sortOrder: -100_000 } });
    const id = await contract(w.customerId, { allSites: false, siteIds: [w.a], slaIds: [sla.id] });

    // A request under the contract gets the SLA its contract names.
    const under = await raise("under the contract", w.requesterId, { siteId: w.a });
    expect(under.serviceContractId).toBe(id);
    expect(under.slaId).toBe(sla.id);
    // An SLA named by a service contract is kept from every other request.
    const elsewhere = await raise("not under it", w.requesterId, { siteId: w.b });
    expect(elsewhere.serviceContractId).toBeNull();
    expect(elsewhere.slaId).not.toBe(sla.id);
    const stranger = await world();
    expect((await raise("another customer", stranger.requesterId)).slaId).not.toBe(sla.id);

    // Moved to the covered site: the contract and its SLA follow.
    await updateRequest(elsewhere.id, { siteId: w.a }, admin);
    const moved = await db.request.findUniqueOrThrow({ where: { id: elsewhere.id } });
    expect(moved.serviceContractId).toBe(id);
    expect(moved.slaId).toBe(sla.id);
    const history = await db.auditLog.findMany({ where: { entityType: "Request", entityId: elsewhere.id } });
    expect(JSON.stringify(history.map((h) => h.changes))).toContain("Service contract");
    // And back: the contract goes, and so does its SLA.
    await updateRequest(elsewhere.id, { siteId: w.b }, admin);
    const back = await db.request.findUniqueOrThrow({ where: { id: elsewhere.id } });
    expect(back.serviceContractId).toBeNull();
    expect(back.slaId).not.toBe(sla.id);
  });
});

describe("visits", () => {
  it("are planned again when the term changes; the ones done stay and count", async () => {
    const w = await world();
    const id = await contract(w.customerId, { visitsPerYear: 4 });
    const first = (await db.serviceVisit.findMany({ where: { contractId: id }, orderBy: { plannedFor: "asc" } }))[0];
    // Two covered sites: the site is chosen on each visit.
    expect(first.siteId).toBeNull();
    expect(await markVisitDone(admin.id!, first.id, { doneOn: day(-1), note: " filters cleaned " })).toEqual({ ok: true });
    const again = await saveServiceContract(admin.id!, id, terms(w.customerId, { visitsPerYear: 2 }));
    expect(again).toMatchObject({ ok: true });
    const now = await db.serviceVisit.findMany({ where: { contractId: id }, orderBy: { plannedFor: "asc" } });
    // Two a year, one of them already done.
    expect(now).toHaveLength(2);
    expect(now.filter((v) => v.doneOn)).toMatchObject([{ id: first.id, note: "filters cleaned", doneById: admin.id }]);
    // Saving without changing the term leaves the plan alone.
    const kept = now.map((v) => v.id);
    await saveServiceContract(admin.id!, id, terms(w.customerId, { visitsPerYear: 2, name: `${P}renamed ${++n}` }));
    expect((await db.serviceVisit.findMany({ where: { contractId: id }, orderBy: { plannedFor: "asc" } })).map((v) => v.id)).toEqual(kept);
  });

  it("are done on a day that has come, under a request of the same customer only, and a visit done is kept", async () => {
    const w = await world();
    const other = await world();
    const id = await contract(w.customerId);
    expect(refusedField(await saveVisit(admin.id!, id, null, { plannedFor: day(400) }))).toBe("plannedFor");
    expect(refusedField(await saveVisit(admin.id!, id, null, { plannedFor: day(10), siteId: other.a }))).toBe("siteId");
    expect(await saveVisit(admin.id!, id, null, { plannedFor: day(10), siteId: w.b })).toEqual({ ok: true });
    const v = await db.serviceVisit.findFirstOrThrow({ where: { contractId: id } });
    // Moved: its reminder is armed again.
    await db.serviceVisit.update({ where: { id: v.id }, data: { remindedAt: new Date() } });
    expect(await saveVisit(admin.id!, id, v.id, { plannedFor: day(3), siteId: w.a })).toEqual({ ok: true });
    expect(await db.serviceVisit.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ siteId: w.a, remindedAt: null });

    const mine = await raise("visit ticket", w.requesterId, { siteId: w.a });
    const theirs = await raise("someone else's ticket", other.requesterId);
    expect(refusedField(await markVisitDone(admin.id!, v.id, { doneOn: day(5) }))).toBe("doneOn");
    expect(refusedField(await markVisitDone(admin.id!, v.id, { doneOn: day(0), requestNumber: theirs.number }))).toBe("requestNumber");
    expect(await markVisitDone(admin.id!, v.id, { doneOn: day(0), requestNumber: mine.number })).toEqual({ ok: true });
    expect((await db.serviceVisit.findUniqueOrThrow({ where: { id: v.id } })).requestId).toBe(mine.id);
    // One request, one visit.
    await saveVisit(admin.id!, id, null, { plannedFor: day(20) });
    const second = await db.serviceVisit.findFirstOrThrow({ where: { contractId: id, doneOn: null } });
    expect(refusedField(await markVisitDone(admin.id!, second.id, { doneOn: day(0), requestNumber: mine.number }))).toBe("requestNumber");

    expect(await removeVisit(admin.id!, v.id)).toMatchObject({ error: expect.stringContaining("stays") });
    expect(await reopenVisit(admin.id!, v.id)).toEqual({ ok: true });
    expect(await db.serviceVisit.findUniqueOrThrow({ where: { id: v.id } })).toMatchObject({ doneOn: null, requestId: null });
    expect(await removeVisit(admin.id!, v.id)).toEqual({ ok: true });
    expect(await db.serviceVisit.count({ where: { id: v.id } })).toBe(0);
  });
});

describe("renewing and ending", () => {
  it("a renewal starts the day after, on the same terms, once", async () => {
    const w = await world();
    const sla = await db.sla.create({ data: { name: `${P}Silver ${++n}`, kind: "INCIDENT", resolutionMinutes: 480 } });
    const id = await contract(w.customerId, { allSites: false, siteIds: [w.a, w.b], slaIds: [sla.id], visitsPerYear: 2, value: "1000" });
    const old = await db.serviceContract.findUniqueOrThrow({ where: { id } });
    expect(refusedField(await renewServiceContract(admin.id!, id, old.endDate))).toBe("endDate");
    const r = await renewServiceContract(admin.id!, id, day(700), "1200");
    if ("error" in r) throw new Error(JSON.stringify(r.fieldErrors));
    const renewed = await db.serviceContract.findUniqueOrThrow({ where: { id: r.id }, include: { sites: true, slas: true, visits: true } });
    expect(renewed).toMatchObject({ renewedFromId: id, name: old.name, customerId: w.customerId, visitsPerYear: 2 });
    expect(renewed.startDate.getTime()).toBe(old.endDate.getTime() + DAY_MS);
    expect(renewed.value?.toString()).toBe("1200");
    expect(renewed.sites.map((s) => s.siteId).sort()).toEqual([w.a, w.b].sort());
    expect(renewed.slas.map((s) => s.slaId)).toEqual([sla.id]);
    expect(renewed.visits.length).toBeGreaterThan(0);
    expect(renewed.visits.every((v) => v.plannedFor >= renewed.startDate && v.plannedFor <= renewed.endDate)).toBe(true);
    expect(refusedField(await renewServiceContract(admin.id!, id, day(700)))).toBe("endDate");
    // A request today is still under the old one; the renewal takes over on its first day.
    expect(await contractForRequest(db, w.customerId, w.a, new Date())).toBe(id);
    expect(await contractForRequest(db, w.customerId, w.a, day(340))).toBe(r.id);
    const cancelled = await contract(w.customerId);
    await cancelServiceContract(admin.id!, cancelled, null);
    expect(refusedField(await renewServiceContract(admin.id!, cancelled, day(700)))).toBe("endDate");
  });

  it("nothing with requests or work under it is deleted, and its customer stays", async () => {
    const w = await world();
    const id = await contract(w.customerId);
    await raise("under it", w.requesterId);
    expect(await deleteServiceContract(admin.id!, id)).toMatchObject({ error: expect.stringContaining("Cancel it instead") });
    const other = await world();
    expect(refusedField(await saveServiceContract(admin.id!, id, terms(other.customerId)))).toBe("customerId");
    // A customer with a service contract is switched off, not deleted.
    const lone = await world();
    await db.user.deleteMany({ where: { id: lone.requesterId } });
    const spare = await contract(lone.customerId);
    expect(await deleteCustomer(admin.id!, lone.customerId)).toMatchObject({ error: expect.stringContaining("service contract") });
    expect(await deleteServiceContract(admin.id!, spare)).toEqual({ ok: true });
    expect(await deleteCustomer(admin.id!, lone.customerId)).toEqual({ ok: true });
  });
});

describe("the daily reminders", () => {
  it("tell the owner once that a contract is ending and that a visit is coming up", async () => {
    const w = await world();
    const id = await contract(w.customerId, { startDate: day(-300), endDate: day(20), notifyDaysBefore: 30 });
    await saveVisit(admin.id!, id, null, { plannedFor: day(3), siteId: w.a });
    const far = await contract(w.customerId, { allSites: false, siteIds: [w.b] });
    const mails = () => db.emailMessage.findMany({ where: { entityType: "ServiceContract", entityId: { in: [id, far] } }, select: { subject: true, entityId: true } });

    await sendServiceContractReminders();
    const first = await mails();
    expect(first.every((m) => m.entityId === id)).toBe(true);
    expect(first.filter((m) => m.subject.includes("ending soon"))).toHaveLength(1);
    expect(first.filter((m) => m.subject.includes("Visit due"))).toHaveLength(1);
    expect((await db.serviceContract.findUniqueOrThrow({ where: { id } })).remindedForEnd).not.toBeNull();
    // The next day's run says nothing new.
    await sendServiceContractReminders();
    expect(await mails()).toHaveLength(first.length);
    // A new end date arms the reminder again (the owner is kept: a save with no owner takes the owner off).
    await saveServiceContract(admin.id!, id, terms(w.customerId, { startDate: day(-300), endDate: day(25), notifyDaysBefore: 30, ownerId: admin.id }));
    await sendServiceContractReminders();
    expect((await mails()).filter((m) => m.subject.includes("ending soon"))).toHaveLength(2);
  });
});