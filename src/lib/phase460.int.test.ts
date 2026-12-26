// Phase 460: customers, their sites and their service contracts from a spreadsheet, against the
// database. The check writes nothing; loading twice adds nothing; what was changed by hand stays;
// a row that is not clear is left out and the others go in; a renewal is tied to the contract
// before it; and nothing that is loaded sends a mail.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { saveCustomer } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { planContracts } from "@/lib/imports/contracts";
import { ImportStop } from "@/lib/imports/plan";
import { applyWizard, validateWizard, type WizardModule } from "@/lib/imports/wizard";
import { createRequest } from "@/lib/requests/service";
import { holdReminders, linkRenewal, saveServiceContract, sendServiceContractReminders } from "@/lib/service-contracts/service";
import { DAY_MS, isoDay } from "@/lib/service-contracts/terms";
import { xlsx } from "@/lib/xlsx";

const MARK = "p460.int.test";
const P = "INTP460 ";
let admin: string;
let other: string;
const today = new Date(`${isoDay(new Date())}T00:00:00Z`);
const day = (offset: number) => isoDay(new Date(today.getTime() + offset * DAY_MS));

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: `@${MARK}` } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  const cids = (await db.customer.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
  const kids = (await db.serviceContract.findMany({ where: { customerId: { in: cids } }, select: { id: true } })).map((c) => c.id);
  const sids = (await db.site.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((s) => s.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: [...rids, ...cids, ...kids, ...sids] } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: [...rids, ...kids] } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.serviceContract.deleteMany({ where: { id: { in: kids } } });
  await db.importRun.deleteMany({ where: { fileName: { startsWith: "intp460" } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.updateMany({ where: { id: { in: uids } }, data: { siteId: null, customerId: null } });
  await db.customer.deleteMany({ where: { id: { in: cids } } });
  await db.site.deleteMany({ where: { id: { in: sids } } });
}

beforeAll(async () => {
  await cleanup();
  await db.user.deleteMany({ where: { email: { endsWith: `@${MARK}` } } });
  admin = (await db.user.create({ data: { email: `admin@${MARK}`, name: "P460 Admin", userType: "TECHNICIAN" } })).id;
  other = (await db.user.create({ data: { email: `priya@${MARK}`, name: "P460 Priya Nair", userType: "TECHNICIAN" } })).id;
});
beforeEach(cleanup);
afterAll(async () => {
  await cleanup();
  await db.user.deleteMany({ where: { email: { endsWith: `@${MARK}` } } });
  await db.$disconnect();
});

const check = async (module: WizardModule, source: string | Uint8Array) => {
  const plan = await validateWizard(module, source, { actorId: admin, fileName: "intp460.csv" });
  expect(plan.error).toBeUndefined();
  return plan;
};
const load = async (module: WizardModule, source: string | Uint8Array) => applyWizard(module, "intp460.csv", (await check(module, source)).rows, admin);
const states = (rows: { state?: string }[]) => rows.map((r) => r.state);
/** Every note, with the prefix of the names taken out so that it reads as a person sees it. */
const notes = (rows: { note?: string }[]) => rows.map((r) => (r.note ?? "").replaceAll(P, ""));

const CUSTOMERS = `Customer,Site,Address,Site contact
${P}Example Traders Pvt Ltd,${P}Pune Works,"Plot 4, Example Road",Priya Nair
${P}EXAMPLE TRADERS PRIVATE LIMITED,${P}Nagpur Depot,,
${P}Sample Mills,${P}Mill,"Mill Road, Nashik",`;
const HEAD = "Contract No,Customer,Contract name,Site,Type of Amc's,PO Number,AMC Start Date,AMC End Date,PO Value,Billing Schedule,Visits,Owner,Renews";
const contractOf = (contractNo: string) => db.serviceContract.findFirstOrThrow({ where: { contractNo, customer: { name: { startsWith: P } } }, include: { sites: { include: { site: true } }, visits: { orderBy: { plannedFor: "asc" } }, assets: true, customer: true } });

describe("customers and sites", () => {
  it("makes one customer of two spellings, writes nothing on the check, and adds nothing the second time", async () => {
    const plan = await check("customers", CUSTOMERS);
    expect(states(plan.rows)).toEqual(["ADD", "ADD", "ADD"]);
    expect(notes(plan.rows)[1]).toBe("Read as Example Traders Pvt Ltd. New site.");
    expect(plan.summary?.[0]).toBe("2 new customers and 3 new sites.");
    expect(await db.customer.count({ where: { name: { startsWith: P } } })).toBe(0);

    expect(await load("customers", CUSTOMERS)).toEqual({ created: 3, updated: 0, skipped: 0 });
    const made = await db.customer.findMany({ where: { name: { startsWith: P } }, orderBy: { name: "asc" }, include: { sites: { orderBy: { name: "asc" } } } });
    expect(made.map((c) => [c.name, c.sites.map((s) => s.name)])).toEqual([
      [`${P}Example Traders Pvt Ltd`, [`${P}Nagpur Depot`, `${P}Pune Works`]],
      [`${P}Sample Mills`, [`${P}Mill`]],
    ]);
    expect(made[0].sites[1].description).toBe("Plot 4, Example Road\nContact: Priya Nair");

    const again = await check("customers", CUSTOMERS);
    expect(states(again.rows)).toEqual(["SAME", "SAME", "SAME"]);
    expect(await applyWizard("customers", "intp460.csv", again.rows, admin)).toEqual({ created: 0, updated: 0, skipped: 0 });
    expect(await db.auditLog.count({ where: { entityId: { in: made.map((c) => c.id) } } })).toBe(2);
  });

  it("puts a site the desk has under its customer with its people and requests, and takes nothing off a customer", async () => {
    const site = await db.site.create({ data: { name: `${P}Old Office` } });
    const kept = await db.site.create({ data: { name: `${P}Kept Office` } });
    const saved = await saveCustomer(admin, null, { name: `${P}Sample Mills`, isActive: true, domains: ["p460-mills.example"], siteIds: [kept.id], accountManagerId: other });
    if ("error" in saved) throw new Error(saved.error);
    const person = await db.user.create({ data: { email: `r1@${MARK}`, name: "P460 Requester", siteId: site.id } });
    const request = await createRequest({ kind: "INCIDENT", subject: `${P}Camera down`, requesterId: person.id, siteId: site.id } as never, { id: admin, name: "P460 Admin", type: "user" }, { source: "console" });

    const file = `Customer,Short name,Site\n${P}Sample Mills Ltd,P460SM,${P}old office`;
    const plan = await check("customers", file);
    expect(states(plan.rows)).toEqual(["UPDATE"]);
    expect(notes(plan.rows)[0]).toBe("Read as Sample Mills. Short name. The site is put under the customer, with 1 person and 1 request.");
    expect(await applyWizard("customers", "intp460.csv", plan.rows, admin)).toEqual({ created: 0, updated: 1, skipped: 0 });
    const now = await db.customer.findUniqueOrThrow({ where: { id: saved.id }, include: { domains: true, sites: true } });
    expect([now.code, now.accountManagerId, now.domains.map((d) => d.domain), now.sites.map((s) => s.name).sort()]).toEqual(["P460SM", other, ["p460-mills.example"], [`${P}Kept Office`, `${P}Old Office`]]);
    expect((await db.user.findUniqueOrThrow({ where: { id: person.id } })).customerId).toBe(saved.id);
    expect((await db.request.findFirstOrThrow({ where: { subject: { startsWith: P } } })).customerId).toBe(saved.id);
    expect(request).toBeTruthy();
    await db.request.deleteMany({ where: { subject: { startsWith: P } } });
    await db.user.delete({ where: { id: person.id } });
  });

  it("leaves out what is not clear and loads the rest", async () => {
    await load("customers", CUSTOMERS);
    await db.customer.create({ data: { name: `${P}Closed Company`, isActive: false } });
    const plan = await check(
      "customers",
      `Customer,Account manager,Site
,,${P}Nowhere
${P}Sample Mills,,${P}Pune Works
${P}Sample Mills,Nobody Known,${P}Yard
${P}Closed Company,,${P}Yard
${P}Sample Mills,priya@${MARK},${P}Yard
${P}Example Traders,,${P}Yard`,
    );
    expect(states(plan.rows)).toEqual(["SKIP", "SKIP", "SKIP", "SKIP", "ADD", "SKIP"]);
    expect(notes(plan.rows)).toEqual([
      "No customer is named.",
      "A site called Pune Works belongs to Example Traders Pvt Ltd. Site names are used once: write the customer's name in front.",
      "No technician called Nobody Known.",
      "Closed Company is switched off.",
      "Account manager. New site.",
      "Line 6 gives a site of this name to Sample Mills. Site names are used once: write the customer's name in front.",
    ]);
    expect(await applyWizard("customers", "intp460.csv", plan.rows, admin)).toEqual({ created: 1, updated: 0, skipped: 5 });
    expect(await db.importRun.findFirst({ where: { fileName: "intp460.csv" }, orderBy: { createdAt: "desc" } })).toMatchObject({ module: "customers", rows: 6, created: 1, updated: 0 });
  });
});

describe("service contracts", () => {
  const FIRST = `${HEAD}
101_1,${P}Example Traders,${P}Pune Works CCTV (Old),${P}Pune Works,CAMC,PO-1,${day(-400)},${day(-36)},"1,00,000",Quarterly (After),Quaterly PM,,
101_2,${P}Example Traders,${P}Pune Works CCTV (New),${P}Pune Works,CAMC,PO-2,${day(-35)},${day(329)},"1,20,000",Quarterly (Advanced),Quaterly PM,P460 Priya Nair,
102,${P}Sample Mills,${P}Mill AMC,,NCAMC,,${day(-300)},${day(20)},50000.50,Bi Monthly (After),Monthly PM,,
103,${P}Sample Mills,${P}Mill Manpower,all,MANPOWER,,${day(10)},${day(374)},,Monthly (Advance),,,`;

  it("adds contracts with their terms, ties the renewal, plans visits from today on, and changes nothing the second time", async () => {
    await load("customers", CUSTOMERS);
    const plan = await check("contracts", FIRST);
    expect(states(plan.rows)).toEqual(["ADD", "ADD", "ADD", "ADD"]);
    expect(notes(plan.rows)[1]).toMatch(/^Example Traders Pvt Ltd, Pune Works, .* Follows on from 101_1\.$/);
    expect(plan.summary?.[0]).toBe("4 new contracts, 0 changed, 0 without a change, 0 left out.");
    expect(await db.serviceContract.count({ where: { name: { startsWith: P } } })).toBe(0);
    expect(await applyWizard("contracts", "intp460.csv", plan.rows, admin)).toEqual({ created: 4, updated: 0, skipped: 0 });

    const old = await contractOf("101_1");
    const now = await contractOf("101_2");
    expect([old.kind, old.value?.toString(), old.billing, old.invoiceTiming, old.customerRef, isoDay(old.startDate), isoDay(old.endDate)]).toEqual(["CMC", "100000", "QUARTERLY", "ARREARS", "PO-1", day(-400), day(-36)]);
    // Ended: no visit is planned, so none shows as missed.
    expect([old.visits.length, old.visitFrequency]).toEqual([0, null]);
    expect([now.renewedFromId, now.ownerId, now.sites.map((s) => s.site.name), now.allSites]).toEqual([old.id, other, [`${P}Pune Works`], false]);
    expect(now.visits.length).toBeGreaterThanOrEqual(3);
    expect(now.visits.every((v) => v.plannedFor.getTime() > Date.now())).toBe(true);
    // One site: found without a Site column. Two-monthly billing has no word on the desk, so it is a note.
    const mill = await contractOf("102");
    expect([mill.kind, mill.billing, mill.billingNotes, mill.sites.map((s) => s.site.name), mill.ownerId]).toEqual(["AMC", null, "Billed every two months.", [`${P}Mill`], admin]);
    expect(await contractOf("103")).toMatchObject({ kind: "OM", allSites: true, value: null, billing: "MONTHLY" });

    const again = await check("contracts", FIRST);
    expect(states(again.rows)).toEqual(["SAME", "SAME", "SAME", "SAME"]);
    const audits = await db.auditLog.count({ where: { entityType: "ServiceContract", actorId: admin } });
    expect(await applyWizard("contracts", "intp460.csv", again.rows, admin)).toEqual({ created: 0, updated: 0, skipped: 0 });
    expect(await db.auditLog.count({ where: { entityType: "ServiceContract", actorId: admin } })).toBe(audits);
    expect(await db.serviceContract.count({ where: { name: { startsWith: P } } })).toBe(4);
  });

  it("sends no mail for what it loads, and the ones due later still go", async () => {
    await load("customers", CUSTOMERS);
    await load("contracts", FIRST);
    // 102 ends in 20 days and has a visit soon; a visit of today's making is due within the week.
    const mill = await contractOf("102");
    await db.serviceVisit.create({ data: { contractId: mill.id, plannedFor: new Date(today.getTime() + 3 * DAY_MS) } });
    await db.$transaction((tx) => holdReminders(tx, mill.id));
    await sendServiceContractReminders();
    const ids = (await db.serviceContract.findMany({ where: { name: { startsWith: P } }, select: { id: true } })).map((c) => c.id);
    expect(await db.emailMessage.count({ where: { entityId: { in: ids } } })).toBe(0);
    expect((await db.serviceContract.findUniqueOrThrow({ where: { id: mill.id } })).remindedForEnd?.getTime()).toBe(mill.endDate.getTime());
    // Without that, it would have been: the reminder is held, not broken.
    await db.serviceContract.update({ where: { id: mill.id }, data: { remindedForEnd: null } });
    expect((await sendServiceContractReminders()).reminders).toBeGreaterThanOrEqual(1);
    expect(await db.emailMessage.count({ where: { entityId: mill.id } })).toBe(1);
    // The other contract is announced when its own time comes.
    const now = await contractOf("101_2");
    expect(now.remindedForEnd).toBeNull();
    expect(now.visits.filter((v) => v.plannedFor.getTime() > Date.now() + 7 * DAY_MS).every((v) => v.remindedAt === null)).toBe(true);
  });

  it("changes only what is filled in and differs, and keeps what was set by hand", async () => {
    await load("customers", CUSTOMERS);
    await load("contracts", FIRST);
    const before = await contractOf("101_2");
    await db.serviceContract.update({ where: { id: before.id }, data: { exclusions: "Set by hand", spareParts: "INCLUDED", notifyDaysBefore: 30, description: "By hand" } });
    const depot = await db.site.findUniqueOrThrow({ where: { name: `${P}Nagpur Depot` } });
    await db.serviceContractSite.create({ data: { contractId: before.id, siteId: depot.id, contact: "Kept" } });
    // No customer in the file: the number says whose it is. The empty cells stay as they are.
    const plan = await check("contracts", `Contract No,Contract name,Start date,End date,PO Value,PO Number,Address\n101_2,,${day(-35)},${day(340)},125000,,"Gate 2, Example Road"`);
    expect(plan.rows[0]).toMatchObject({ state: "UPDATE" });
    expect(plan.rows[0].note).toMatch(/^SC-\d+: end date, value\. The address is not read: the row does not name one site\.$/);
    await applyWizard("contracts", "intp460.csv", plan.rows, admin);
    const after = await contractOf("101_2");
    expect([after.value?.toString(), isoDay(after.endDate), after.customerRef, after.exclusions, after.spareParts, after.notifyDaysBefore, after.description, after.ownerId, after.name]).toEqual(["125000", day(340), "PO-2", "Set by hand", "INCLUDED", 30, "By hand", other, before.name]);
    expect(after.sites.map((s) => [s.site.name, s.contact]).sort()).toEqual([[`${P}Nagpur Depot`, "Kept"], [`${P}Pune Works`, null]]);
  });

  it("ties next year's contract to this year's from the tracker alone, without a Customer or Site column", async () => {
    await load("customers", CUSTOMERS);
    await load("contracts", FIRST);
    const next = `S.No.,Contract No,Site Name,Company,Type of Amc's,AMC Start Date,AMC End Date\n1,101_3,${P}Pune Works CCTV,OWN-CO,CAMC,${day(330)},${day(694)}`;
    const plan = await check("contracts", next);
    const old = await contractOf("101_2");
    expect(plan.rows[0]).toMatchObject({ state: "ADD" });
    expect(plan.rows[0].note).toMatch(new RegExp(`Follows on from SC-${old.number}\\.$`));
    expect(plan.unread).toEqual(["S.No.", "Company"]);
    await applyWizard("contracts", "intp460.csv", plan.rows, admin);
    expect(await contractOf("101_3")).toMatchObject({ renewedFromId: old.id, customerId: old.customerId });
    expect((await contractOf("101_3")).sites.map((s) => s.site.name)).toEqual([`${P}Pune Works`]);
  });

  it("leaves out each row that is not clear, with the reason", async () => {
    await load("customers", CUSTOMERS);
    await load("contracts", FIRST);
    const term = `${day(0)},${day(364)}`;
    const plan = await check(
      "contracts",
      `${HEAD}
,,,,,,,,,,,,x
201,${P}Example Traders,${P}A,${P}Pune Works,CAMC,,,${day(3)},,,,,
202,${P}Example Traders,${P}A,${P}Pune Works,CAMC,,soon,${day(3)},,,,,
203,${P}Example Traders,${P}A,${P}Pune Works,CAMC,,${day(3)},${day(0)},,,,,
204,${P}Example Traders,${P}A,${P}Pune Works,,,${term},,,,,
205,${P}Example Traders,${P}A,${P}Pune Works,MANPOWER + NCAMC,,${term},,,,,
206,${P}Unknown Company,${P}A,,CAMC,,${term},,,,,
207,${P}Example Traders,${P}A,${P}Mill,CAMC,,${term},,,,,
208,${P}Example Traders,${P}A,,CAMC,,${term},,,,,
209,,${P}Never Heard Of,,CAMC,,${term},,,,,
102,${P}Example Traders,${P}A,${P}Pune Works,CAMC,,${term},,,,,
210,${P}Example Traders,${P}A,${P}Pune Works,CAMC,,${term},ten,,,,
211,${P}Example Traders,${P}A,${P}Pune Works,CAMC,,${term},,,,,
211,${P}Example Traders,${P}A,${P}Pune Works,CAMC,,${term},,,,,`,
    );
    const mill = await contractOf("102");
    expect(states(plan.rows)).toEqual([...Array(12).fill("SKIP"), "ADD", "SKIP"]);
    expect(notes(plan.rows).filter((_, i) => i !== 12)).toEqual([
      "The row has no contract number and no name.",
      "The start date is missing.",
      'The start date "soon" is not a date.',
      "It ends before it starts.",
      "The type is missing: AMC, CAMC, O&M, Warranty or Other.",
      'The type "MANPOWER + NCAMC" is not known. Use AMC, CAMC, O&M, Warranty or Other.',
      "No customer called Unknown Company. Import the customers first.",
      "Example Traders Pvt Ltd has no site called Mill. Import the sites first.",
      "Example Traders Pvt Ltd has 2 sites. Fill in the Site column.",
      "Not clear whose contract this is. Fill in the Customer column.",
      `The number 102 is SC-${mill.number}, a contract of Sample Mills.`,
      'The value "ten" is not an amount.',
      "The same contract as on line 14.",
    ]);
    expect(await applyWizard("contracts", "intp460.csv", plan.rows, admin)).toEqual({ created: 1, updated: 0, skipped: 13 });
    // Its number was changed in the file: a second contract would be made of the first.
    const renamed = await check("contracts", `${HEAD}\n212,${P}Sample Mills,${P}Mill AMC,,NCAMC,,${day(-300)},${day(20)},,,,,`);
    expect(notes(renamed.rows)).toEqual([`Looks like SC-${mill.number}, which has another number: the same name and first day. Put the number right in the file or on the contract.`]);
  });

  it("takes everything back when something changed since the check", async () => {
    await load("customers", CUSTOMERS);
    const plan = await check("contracts", FIRST);
    // The site goes to another customer between the check and the import.
    const mills = await db.customer.findUniqueOrThrow({ where: { name: `${P}Sample Mills` } });
    await db.site.update({ where: { name: `${P}Pune Works` }, data: { customerId: mills.id } });
    await expect(applyWizard("contracts", "intp460.csv", [...plan.rows].reverse(), admin)).rejects.toThrow(ImportStop);
    expect(await db.serviceContract.count({ where: { name: { startsWith: P } } })).toBe(0);
    expect(await db.importRun.count({ where: { fileName: "intp460.csv", module: "contracts" } })).toBe(0);
  });

  it("reads a workbook: dates, numbers and the sheet that fits", async () => {
    await load("customers", CUSTOMERS);
    const book = xlsx([
      { name: "Summary", headers: ["Type", "Count"], rows: [["CAMC", 1]] },
      { name: "Tracker", headers: ["Contract No", "Customer", "Site Name", "Site", "Type of Amc's", "AMC Start Date", "AMC End Date", "PO Value", "Billing value", "Cameras"], rows: [[301, `${P}Sample Mills`, `${P}Mill CCTV`, null, "CAMC", day(-10), day(354), 240480.5, 20040.04, 24]] },
    ]);
    const plan = await planContracts(book, admin, 100);
    expect([plan.sheet, states(plan.rows)]).toEqual(["Tracker", ["ADD"]]);
    await applyWizard("contracts", "intp460.xlsx", plan.rows, admin);
    const c = await contractOf("301");
    expect([c.value?.toString(), c.billingNotes, c.assets.map((a) => [a.system, a.item, a.quantity])]).toEqual(["240480.5", "Each bill: ₹ 20,040.04 before tax.", [["CCTV", "Cameras", 24]]]);
  });
});

describe("tying a contract to the one before", () => {
  it("refuses another customer's, one that starts later, and one renewed already", async () => {
    await load("customers", CUSTOMERS);
    const [a, b] = await Promise.all(["Example Traders Pvt Ltd", "Sample Mills"].map((n) => db.customer.findUniqueOrThrow({ where: { name: P + n } })));
    const make = async (customerId: string, from: number) => {
      const r = await saveServiceContract(admin, null, { name: `${P}K${from}`, kind: "AMC", customerId, startDate: new Date(`${day(from)}T00:00:00Z`), endDate: new Date(`${day(from + 100)}T00:00:00Z`), visitsPerYear: 0, allSites: true, siteIds: [], slaIds: [], notifyDaysBefore: 0 });
      if ("error" in r) throw new Error(r.error);
      return r.id;
    };
    const [one, two, three, theirs] = [await make(a.id, -200), await make(a.id, -99), await make(a.id, 2), await make(b.id, -300)];
    const tie = (id: string, earlier: string) => db.$transaction((tx) => linkRenewal(tx, admin, id, earlier));
    expect(await tie(two, theirs)).toMatch(/another customer/);
    expect(await tie(one, two)).toMatch(/did not start before/);
    expect(await tie(two, one)).toBeNull();
    expect(await tie(two, one)).toBeNull();
    expect(await tie(three, one)).toMatch(/already been renewed/);
    expect(await db.auditLog.count({ where: { entityId: one, action: "renew" } })).toBe(1);
  });
});
