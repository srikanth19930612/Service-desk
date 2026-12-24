// Phase 429: the six-step contract form, against the database. A contract's priority targets are
// kept as SLAs it owns, which give its requests (of either kind) their due times and nobody
// else's; its visits follow the cycles from the first planned visit, at each covered site; its
// equipment, site details and terms are saved, kept by a caller that does not know them, copied
// by a renewal, and gone with the contract.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveCustomer } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { createRequest, updateRequest, type Actor } from "@/lib/requests/service";
import { deleteServiceContract, markVisitDone, renewServiceContract, saveServiceContract, type ServiceContractInput } from "@/lib/service-contracts/service";
import { DAY_MS, isoDay } from "@/lib/service-contracts/terms";

const MARK = "p429.int.test";
const P = "INTP429 ";
let admin: Actor;
let high: string;
let low: string;
let n = 0;
const day = (s: string) => new Date(`${s}T00:00:00Z`);
const today = day(isoDay(new Date()));
const from = (offset: number) => new Date(today.getTime() + offset * DAY_MS);

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: `@${MARK}` } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const cids = (await db.customer.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  const kids = (await db.serviceContract.findMany({ where: { customerId: { in: cids } }, select: { id: true } })).map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...cids, ...kids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...rids, ...kids] } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.serviceContract.deleteMany({ where: { id: { in: kids } } });
  await db.sla.deleteMany({ where: { name: { startsWith: P } } });
  await db.priority.deleteMany({ where: { name: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.customer.deleteMany({ where: { id: { in: cids } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `admin@${MARK}`, name: "P429 Admin", userType: "TECHNICIAN" } });
  admin = { id: u.id, name: u.name, type: "user" };
  high = (await db.priority.create({ data: { name: `${P}High` } })).id;
  low = (await db.priority.create({ data: { name: `${P}Low` } })).id;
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
  const requester = await db.user.create({ data: { email: `r${k}@${MARK}`, name: `P429 Requester ${k}`, customerId: saved.id } });
  return { customerId: saved.id, a: a.id, b: b.id, requesterId: requester.id };
}
const terms = (customerId: string, extra: Partial<ServiceContractInput> = {}): ServiceContractInput => ({
  name: `${P}AMC ${++n}`,
  kind: "AMC",
  customerId,
  startDate: from(-30),
  endDate: from(334),
  visitsPerYear: 0,
  allSites: true,
  siteIds: [],
  slaIds: [],
  notifyDaysBefore: 90,
  ...extra,
});
const save = (customerId: string, extra: Partial<ServiceContractInput> = {}, id: string | null = null) => saveServiceContract(admin.id!, id, terms(customerId, extra));
const contract = async (customerId: string, extra: Partial<ServiceContractInput> = {}) => {
  const r = await save(customerId, extra);
  if ("error" in r) throw new Error(JSON.stringify(r.fieldErrors));
  return r.id;
};
const raise = async (subject: string, requesterId: string, extra: object = {}) => {
  const made = await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, requesterId, ...extra } as never, admin, { source: "console" });
  return db.request.findUniqueOrThrow({ where: { id: made.id } });
};
const refusedField = (r: object) => ("fieldErrors" in r && r.fieldErrors ? Object.keys(r.fieldErrors as object)[0] : "error" in r ? "error" : null);
const ownSlas = (contractId: string) => db.sla.findMany({ where: { ownerContractId: contractId }, orderBy: { resolutionMinutes: "asc" }, include: { contractTarget: true, escalations: true } });

describe("a contract's priority targets", () => {
  it("are kept as SLAs the contract owns: for its own requests of either kind, and for no one else's", async () => {
    const w = await world();
    const other = await world();
    const id = await contract(w.customerId, {
      supportHours: "24X7",
      targets: [
        { priorityId: high, responseMinutes: 15, onsiteMinutes: 120, resolutionMinutes: 240 },
        { priorityId: low, responseMinutes: 240, resolutionMinutes: 2880 },
      ],
    });
    const c = await db.serviceContract.findUniqueOrThrow({ where: { id }, include: { targets: true } });
    const slas = await ownSlas(id);
    expect(slas.map((s) => [s.name, s.responseMinutes, s.resolutionMinutes])).toEqual([
      [`SC-${c.number} ${P}High`, 15, 240],
      [`SC-${c.number} ${P}Low`, 240, 2880],
    ]);
    // 24 x 7: the clock never stops for hours, weekends or holidays.
    expect(slas.every((s) => s.ignoreOperationalHours && s.includeHolidays && s.includeWeekends && s.isActive)).toBe(true);
    expect(slas[0].criteria).toEqual({ match: "all", conditions: [{ field: "priorityId", operator: "is", value: high }] });
    // The on-site time is recorded on the target; the SLA has no such clock.
    expect(c.targets.find((t) => t.priorityId === high)).toMatchObject({ onsiteMinutes: 120, slaId: slas[0].id });

    const incident = await raise("camera down", w.requesterId, { priorityId: high });
    expect(incident.serviceContractId).toBe(id);
    expect(incident.slaId).toBe(slas[0].id);
    // Counted round the clock from its creation (to within the moment the row was written).
    expect(Math.abs(incident.resolutionDueAt!.getTime() - incident.createdAt.getTime() - 240 * 60_000)).toBeLessThan(5000);
    expect(Math.abs(incident.responseDueAt!.getTime() - incident.createdAt.getTime() - 15 * 60_000)).toBeLessThan(5000);
    // A service request under the contract gets it too.
    const service = await raise("add a camera", w.requesterId, { kind: "SERVICE_REQUEST", priorityId: low });
    expect(service.slaId).toBe(slas[1].id);
    // Its priority changes: so does its SLA.
    await updateRequest(service.id, { priorityId: high } as never, admin);
    expect((await db.request.findUniqueOrThrow({ where: { id: service.id } })).slaId).toBe(slas[0].id);
    // Someone else's request with the same priority is not under these.
    expect((await raise("not ours", other.requesterId, { priorityId: high })).slaId).not.toBe(slas[0].id);
    expect(slas.map((s) => s.id)).not.toContain((await raise("not ours either", other.requesterId, { priorityId: low })).slaId);
  });

  it("change the same SLA, keep its escalations, follow the support hours, and take the SLA away when cleared", async () => {
    const w = await world();
    const id = await contract(w.customerId, { supportHours: "BUSINESS", targets: [{ priorityId: high, responseMinutes: 30, resolutionMinutes: 480 }] });
    const [before] = await ownSlas(id);
    expect(before.ignoreOperationalHours).toBe(false);
    await db.slaEscalation.create({ data: { slaId: before.id, kind: "RESOLUTION", level: 1, offsetMinutes: -30, notifyTechnician: true } });

    expect("ok" in (await save(w.customerId, { supportHours: "24X5", targets: [{ priorityId: high, responseMinutes: 20, resolutionMinutes: 300 }] }, id))).toBe(true);
    const [after] = await ownSlas(id);
    expect(after).toMatchObject({ id: before.id, responseMinutes: 20, resolutionMinutes: 300, ignoreOperationalHours: true, includeWeekends: false, includeHolidays: false });
    expect(after.escalations).toHaveLength(1);

    // A caller that knows only the Phase 423 terms changes none of this, but new support hours still reach the SLA.
    expect("ok" in (await save(w.customerId, { supportHours: "24X7" }, id))).toBe(true);
    expect(await ownSlas(id)).toMatchObject([{ id: before.id, resolutionMinutes: 300, includeWeekends: true }]);

    expect(refusedField(await save(w.customerId, { targets: [{ priorityId: high, responseMinutes: 500, resolutionMinutes: 300 }] }, id))).toBe("targets");
    expect(refusedField(await save(w.customerId, { targets: [{ priorityId: "nothing", responseMinutes: 5, resolutionMinutes: 30 }] }, id))).toBe("targets");
    expect(refusedField(await save(w.customerId, { targets: [high, high].map((priorityId) => ({ priorityId, responseMinutes: 5, resolutionMinutes: 30 })) }, id))).toBe("targets");

    // A request keeps its due times when its target is cleared; the SLA is gone.
    const r = await raise("ups alarm", w.requesterId, { priorityId: high });
    expect(r.slaId).toBe(before.id);
    expect("ok" in (await save(w.customerId, { targets: [] }, id))).toBe(true);
    expect(await ownSlas(id)).toEqual([]);
    expect(await db.serviceContractTarget.count({ where: { contractId: id } })).toBe(0);
    const kept = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(kept.slaId).toBeNull();
    expect(kept.resolutionDueAt?.getTime()).toBe(r.resolutionDueAt?.getTime());
  });
});

describe("visits by cycle", () => {
  it("are on the same day every so many months from the first, at each covered site or once a cycle", async () => {
    const w = await world();
    const term = { startDate: day("2027-04-01"), endDate: day("2028-03-31") };
    const id = await contract(w.customerId, { ...term, allSites: false, siteIds: [w.a, w.b], visitFrequency: "QUARTERLY", firstVisitOn: day("2027-04-10"), visitPerSite: true });
    const planned = async () => (await db.serviceVisit.findMany({ where: { contractId: id }, orderBy: [{ plannedFor: "asc" }, { site: { name: "asc" } }] })).map((v) => `${isoDay(v.plannedFor)} ${v.siteId === w.a ? "A" : v.siteId === w.b ? "B" : "-"}${v.doneOn ? " done" : ""}`);
    expect(await planned()).toEqual(["2027-04-10 A", "2027-04-10 B", "2027-07-10 A", "2027-07-10 B", "2027-10-10 A", "2027-10-10 B", "2028-01-10 A", "2028-01-10 B"]);

    // One visit a cycle: four, with the site left open since two are covered.
    expect("ok" in (await save(w.customerId, { ...term, allSites: false, siteIds: [w.a, w.b], visitPerSite: false }, id))).toBe(true);
    expect(await planned()).toEqual(["2027-04-10 -", "2027-07-10 -", "2027-10-10 -", "2028-01-10 -"]);

    // Every site of the customer, each cycle; a monthly cycle from the 31st takes the last day of a shorter month.
    expect("ok" in (await save(w.customerId, { ...term, allSites: true, siteIds: [], visitPerSite: true, visitFrequency: "HALF_YEARLY", firstVisitOn: day("2027-08-31") }, id))).toBe(true);
    expect(await planned()).toEqual(["2027-08-31 A", "2027-08-31 B", "2028-02-29 A", "2028-02-29 B"]);

    // A visit already done stays and stands for the earliest planned one at its site.
    const first = await db.serviceVisit.findFirstOrThrow({ where: { contractId: id, siteId: w.b }, orderBy: { plannedFor: "asc" } });
    expect("ok" in (await markVisitDone(admin.id!, first.id, { doneOn: today }))).toBe(true);
    expect("ok" in (await save(w.customerId, { ...term, allSites: true, siteIds: [], firstVisitOn: day("2027-09-15") }, id))).toBe(true);
    expect(await planned()).toEqual(["2027-08-31 B done", "2027-09-15 A", "2028-03-15 A", "2028-03-15 B"]);

    // Back to a number a year, spread evenly, as before this phase.
    expect("ok" in (await save(w.customerId, { ...term, visitFrequency: null, visitsPerYear: 2 }, id))).toBe(true);
    expect((await planned()).length).toBe(2);
  });

  it("need the first visit, inside the term, and a plan short enough to keep", async () => {
    const w = await world();
    const term = { startDate: day("2027-04-01"), endDate: day("2028-03-31") };
    expect(refusedField(await save(w.customerId, { ...term, visitFrequency: "MONTHLY" }))).toBe("firstVisitOn");
    expect(refusedField(await save(w.customerId, { ...term, visitFrequency: "MONTHLY", firstVisitOn: day("2027-03-31") }))).toBe("firstVisitOn");
    expect(refusedField(await save(w.customerId, { ...term, visitFrequency: "MONTHLY", firstVisitOn: day("2028-04-01") }))).toBe("firstVisitOn");
    expect(refusedField(await save(w.customerId, { ...term, visitFrequency: "WEEKLY" as never, firstVisitOn: day("2027-04-10") }))).toBe("visitFrequency");
    expect(refusedField(await save(w.customerId, { startDate: day("2027-04-01"), endDate: day("2099-03-31"), visitFrequency: "MONTHLY", firstVisitOn: day("2027-04-10") }))).toBe("visitFrequency");
    expect(await db.serviceContract.count({ where: { customerId: w.customerId } })).toBe(0);
  });
});

describe("the rest of the six steps", () => {
  it("is saved, checked, kept by a caller that does not know it, and replaced as a whole where it is a list", async () => {
    const w = await world();
    const other = await world();
    const id = await contract(w.customerId, {
      allSites: false,
      siteIds: [w.a],
      contractNo: " DEMO-AMC-001 ",
      agreementUrl: "https://files.example.com/agreements/demo-amc-001.pdf",
      contactName: "Site in charge",
      contactEmail: "incharge@customer.example",
      contactPhone: "+91 00000 00000",
      spareParts: "EXCLUDED",
      labourTravel: "BOTH",
      includedServices: "Preventive maintenance, breakdown calls",
      exclusions: "Physical damage",
      serviceTimeZone: "Asia/Kolkata",
      ticketIntake: "DESK",
      uptimeTarget: "99.5",
      escalationNotes: "After two hours: the service manager",
      value: "480000",
      gstRate: "18",
      invoiceTiming: "ARREARS",
      paymentDays: 30,
      renewalMethod: "MANUAL",
      renewalOwnerId: admin.id,
      noticeDays: 30,
      siteDetails: { [w.a]: { address: "Plot 1, Industrial Area", contact: "Gate office, 000" }, [w.b]: { address: "not covered", contact: "" } },
      assets: [
        { siteId: w.a, system: "CCTV", item: "Dome camera", quantity: 24, serials: "See inventory sheet" },
        { system: "VMS / software", item: "Recording server licence", quantity: 1 },
      ],
    });
    const read = () => db.serviceContract.findUniqueOrThrow({ where: { id }, include: { sites: true, assets: { orderBy: { sortOrder: "asc" } } } });
    const c = await read();
    expect(c).toMatchObject({ contractNo: "DEMO-AMC-001", contactEmail: "incharge@customer.example", spareParts: "EXCLUDED", labourTravel: "BOTH", ticketIntake: "DESK", invoiceTiming: "ARREARS", paymentDays: 30, renewalMethod: "MANUAL", renewalOwnerId: admin.id, noticeDays: 30 });
    expect([c.uptimeTarget?.toString(), c.gstRate?.toString()]).toEqual(["99.5", "18"]);
    expect(c.sites).toMatchObject([{ siteId: w.a, address: "Plot 1, Industrial Area", contact: "Gate office, 000" }]);
    expect(c.assets.map((a) => [a.siteId, a.system, a.item, a.quantity, a.serials])).toEqual([
      [w.a, "CCTV", "Dome camera", 24, "See inventory sheet"],
      [null, "VMS / software", "Recording server licence", 1, null],
    ]);

    // Only the Phase 423 terms: everything above stays.
    expect("ok" in (await save(w.customerId, { name: `${P}renamed`, allSites: false, siteIds: [w.a] }, id))).toBe(true);
    expect(await read()).toMatchObject({ name: `${P}renamed`, contractNo: "DEMO-AMC-001", noticeDays: 30, sites: [{ address: "Plot 1, Industrial Area" }], assets: [{ system: "CCTV" }, { system: "VMS / software" }] });
    // The equipment is replaced as a whole; an empty box clears a text.
    expect("ok" in (await save(w.customerId, { allSites: false, siteIds: [w.a], contractNo: "", assets: [{ system: "Access control", item: "Controller", quantity: 2 }] }, id))).toBe(true);
    expect(await read()).toMatchObject({ contractNo: null, assets: [{ system: "Access control", quantity: 2, sortOrder: 0 }] });

    for (const [bad, field] of [
      [{ agreementUrl: "ftp://files" }, "agreementUrl"],
      [{ contactEmail: "not a mail address" }, "contactEmail"],
      [{ uptimeTarget: "101" }, "uptimeTarget"],
      [{ gstRate: "-1" }, "gstRate"],
      [{ paymentDays: 1.5 }, "paymentDays"],
      [{ renewalOwnerId: "nobody" }, "renewalOwnerId"],
      [{ assets: [{ system: "CCTV", item: "", quantity: 1 }] }, "assets"],
      [{ assets: [{ system: "CCTV", item: "Camera", quantity: 0 }] }, "assets"],
      // Equipment at a site of another customer.
      [{ assets: [{ siteId: other.a, system: "CCTV", item: "Camera", quantity: 1 }] }, "assets"],
    ] as [Partial<ServiceContractInput>, string][]) {
      expect(refusedField(await save(w.customerId, { allSites: false, siteIds: [w.a], ...bad }, id)), field).toBe(field);
    }
    expect(await read()).toMatchObject({ assets: [{ system: "Access control" }] });
  });

  it("is copied by a renewal, with SLAs of its own and its first visit as far into the new term; and goes with the contract", async () => {
    const w = await world();
    const term = { startDate: day("2027-04-01"), endDate: day("2028-03-31") };
    const id = await contract(w.customerId, {
      ...term,
      allSites: false,
      siteIds: [w.a],
      contractNo: "DEMO-AMC-002",
      supportHours: "24X7",
      uptimeTarget: "99.5",
      gstRate: "18",
      noticeDays: 30,
      visitFrequency: "QUARTERLY",
      firstVisitOn: day("2027-04-10"),
      siteDetails: { [w.a]: { address: "Plot 2", contact: "Security desk" } },
      assets: [{ siteId: w.a, system: "CCTV", item: "Bullet camera", quantity: 12 }],
      targets: [{ priorityId: high, responseMinutes: 15, onsiteMinutes: 120, resolutionMinutes: 240 }],
    });
    const renewal = await renewServiceContract(admin.id!, id, day("2029-03-31"));
    if ("error" in renewal) throw new Error(JSON.stringify(renewal.fieldErrors));
    const r = await db.serviceContract.findUniqueOrThrow({ where: { id: renewal.id }, include: { sites: true, assets: true, targets: true, visits: { orderBy: { plannedFor: "asc" } } } });
    expect(r).toMatchObject({ contractNo: "DEMO-AMC-002", supportHours: "24X7", noticeDays: 30, visitFrequency: "QUARTERLY", sites: [{ siteId: w.a, address: "Plot 2", contact: "Security desk" }], assets: [{ system: "CCTV", quantity: 12 }] });
    expect(isoDay(r.firstVisitOn!)).toBe("2028-04-10");
    expect(r.visits.map((v) => isoDay(v.plannedFor))).toEqual(["2028-04-10", "2028-07-10", "2028-10-10", "2029-01-10"]);
    expect(r.visits.every((v) => v.siteId === w.a)).toBe(true);
    // Its own SLA for the same target; the old contract's still serves the old contract.
    const [mine] = await ownSlas(renewal.id);
    const [old] = await ownSlas(id);
    expect(mine).toMatchObject({ name: `SC-${r.number} ${P}High`, responseMinutes: 15, resolutionMinutes: 240, ignoreOperationalHours: true });
    expect(mine.id).not.toBe(old.id);
    expect(r.targets).toMatchObject([{ priorityId: high, onsiteMinutes: 120, slaId: mine.id }]);

    // Nothing hangs on the renewal: it is deleted, and its SLA with it. The old one's stays.
    expect(await deleteServiceContract(admin.id!, renewal.id)).toEqual({ ok: true });
    expect(await db.sla.count({ where: { id: mine.id } })).toBe(0);
    expect(await db.serviceContractAsset.count({ where: { contractId: renewal.id } })).toBe(0);
    expect(await db.sla.count({ where: { id: old.id } })).toBe(1);
  });
});
