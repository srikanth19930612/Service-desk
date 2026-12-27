// Phase 501: a customer's service contracts in the portal. Who may read them (the people who read all
// of their company's requests, while the tab is ticked), which contracts show, and above all what
// never does: every private field is filled with a marker that must not come out.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { companyContract, companyContracts, contractsCustomer, customerVisits, showsContractsTab } from "@/lib/portal-contracts";
import { getSetting, saveSetting, SETTINGS } from "@/lib/settings";

const MARK = "@p501.int.test";
const P = "INTP501 ";
const SECRET = "P501-SECRET";
const NOW = new Date("2026-12-27T06:00:00Z");
const d = (s: string) => new Date(`${s}T00:00:00Z`);
type Key = "asha" | "bala" | "chitra" | "dev" | "tech";
const who = {} as Record<Key, { id: string; userType: "REQUESTER" | "TECHNICIAN" }>;
const no = {} as Record<"running" | "later" | "ended" | "canceled" | "other", number>;
let acme: string;
let bolt: string;
let before: Awaited<ReturnType<typeof getSetting<"portal">>>;

async function cleanup() {
  await db.serviceContract.deleteMany({ where: { customer: { name: { startsWith: P } } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.customer.deleteMany({ where: { name: { startsWith: P } } });
}
const tab = (on: boolean) => saveSetting("portal", { ...before, showDepartmentRequests: false, navTabs: on ? [...before.navTabs.filter((t) => t !== "contracts"), "contracts"] : before.navTabs.filter((t) => t !== "contracts") });

beforeAll(async () => {
  await cleanup();
  before = await getSetting("portal");
  acme = (await db.customer.create({ data: { name: `${P}Acme` } })).id;
  bolt = (await db.customer.create({ data: { name: `${P}Bolt` } })).id;
  const plant = await db.site.create({ data: { name: `${P}Acme plant`, customerId: acme } });
  const make = async (key: Key, customerId: string | null, requestViewScope: string | null, userType: "REQUESTER" | "TECHNICIAN" = "REQUESTER") => {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `${SECRET} ${key}`, userType, customerId, requestViewScope } });
    who[key] = { id: u.id, userType };
  };
  await make("asha", acme, "customer");
  // Bala belongs to Acme and is not ticked; Chitra is Bolt's; Dev has the choice but no customer.
  await make("bala", acme, null);
  await make("chitra", bolt, "customer");
  await make("dev", null, "customer");
  await make("tech", acme, "customer", "TECHNICIAN");
  const priority = await db.priority.findFirstOrThrow();
  const status = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  const request = await db.request.create({ data: { number: Number(nextval), kind: "INCIDENT", subject: `${SECRET} request`, requesterId: who.bala.id, createdById: who.bala.id, statusId: status.id } });
  const contract = async (key: keyof typeof no, customerId: string, startDate: string, endDate: string, more: object = {}) => {
    const [n] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('service_contract_number_seq')`;
    no[key] = Number(n.nextval);
    return db.serviceContract.create({ data: { number: no[key], name: `${P}${key}`, customerId, startDate: d(startDate), endDate: d(endDate), ...more } });
  };
  await contract("running", acme, "2026-04-01", "2026-12-27", {
    kind: "CMC",
    contractNo: "ACME/26",
    customerRef: "PO 77",
    allSites: false,
    sites: { create: [{ siteId: plant.id, address: `${SECRET} address`, contact: `${SECRET} contact` }] },
    spareParts: "INCLUDED",
    labourTravel: "BOTH",
    supportHours: "24X7",
    ticketIntake: "DESK",
    uptimeTarget: "99.5",
    includedServices: "Breakdown calls and cleaning.",
    exclusions: "Physical damage.",
    // Everything below is the desk's own.
    description: `${SECRET} remarks`,
    value: "987654.32",
    billing: "QUARTERLY",
    gstRate: "18.25",
    invoiceTiming: "ARREARS",
    paymentDays: 4747,
    billingNotes: `${SECRET} billing`,
    ownerId: who.tech.id,
    contactName: `${SECRET} person`,
    contactEmail: "p501-secret@private.example",
    contactPhone: `${SECRET} phone`,
    agreementUrl: `https://${SECRET}.example/a`,
    escalationNotes: `${SECRET} escalation`,
    slaExceptions: `${SECRET} exceptions`,
    visitTeam: `${SECRET} team`,
    visitChecklist: `${SECRET} checklist`,
    engineersPerShift: 5151,
    roster: `${SECRET} roster`,
    renewalMethod: "NEGOTIATED",
    renewalNotes: `${SECRET} quote status`,
    renewalOwnerId: who.tech.id,
    noticeDays: 6161,
    targets: { create: [{ priorityId: priority.id, responseMinutes: 30, onsiteMinutes: 240, resolutionMinutes: 1440 }] },
    assets: { create: [{ system: "CCTV", item: "Dome camera", quantity: 12, serials: `${SECRET} serial`, siteId: plant.id }] },
    visits: {
      create: [
        { plannedFor: d("2026-06-15"), doneOn: d("2026-06-16"), doneById: who.tech.id, note: `${SECRET} visit note`, siteId: plant.id },
        { plannedFor: d("2026-09-15"), doneOn: d("2026-09-15"), requestId: request.id },
        { plannedFor: d("2026-11-15"), siteId: plant.id },
        { plannedFor: d("2026-12-27"), siteId: plant.id },
      ],
    },
  });
  await contract("later", acme, "2027-01-15", "2028-01-14");
  await contract("ended", acme, "2025-01-01", "2026-12-25");
  await contract("canceled", acme, "2026-01-01", "2027-06-30", { canceledAt: d("2026-08-01"), cancelReason: `${SECRET} reason` });
  await contract("other", bolt, "2026-01-01", "2027-12-31");
});

afterAll(async () => {
  await saveSetting("portal", before);
  await db.request.deleteMany({ where: { subject: { startsWith: SECRET } } });
  await cleanup();
  await db.$disconnect();
});

describe("who reads a customer's contracts", () => {
  it("is a tab that is off until ticked", () => {
    expect(SETTINGS.portal.parse({}).navTabs).not.toContain("contracts");
    expect(SETTINGS.portal.parse({ navTabs: ["requests", "projects"] }).navTabs).not.toContain("contracts");
    expect(SETTINGS.portal.parse({ navTabs: ["", "contracts"] }).navTabs).toEqual(["contracts"]);
  });

  it("nobody while the tab is not ticked, by the address either", async () => {
    await tab(false);
    expect(await contractsCustomer(who.asha)).toBeNull();
    expect(await showsContractsTab(who.asha, NOW)).toBe(false);
  });

  it("then only the people who read all of the company's requests, each their own company's", async () => {
    await tab(true);
    expect(await contractsCustomer(who.asha)).toBe(acme);
    expect(await contractsCustomer(who.chitra)).toBe(bolt);
    // Of the company but not ticked; ticked with no customer; a technician.
    for (const k of ["bala", "dev", "tech"] as const) expect(await contractsCustomer(who[k])).toBeNull();
    expect([await showsContractsTab(who.asha, NOW), await showsContractsTab(who.bala, NOW), await showsContractsTab(who.tech, NOW)]).toEqual([true, false, false]);
  });
});

describe("which contracts show", () => {
  it("the ones running or starting later; not ended, cancelled or another company's", async () => {
    const { rows, total } = await companyContracts(acme, { skip: 0, take: 25, now: NOW });
    expect(total).toBe(2);
    expect(rows.map((r) => [r.number, r.kind, r.status.label])).toEqual([
      [no.running, "CMC", "Active"],
      [no.later, "AMC", "Starts later"],
    ]);
    // Its last day still counts, and the visit planned for today is the next one.
    expect(rows[0].nextVisit).toEqual({ day: d("2026-12-27"), site: `${P}Acme plant` });
    expect(rows[1].nextVisit).toBeNull();
  });

  it("a number of another company, of an ended or of a cancelled contract opens nothing", async () => {
    expect((await companyContract(acme, no.running, NOW))?.number).toBe(no.running);
    for (const n of [no.other, no.ended, no.canceled]) expect(await companyContract(acme, n, NOW)).toBeNull();
    expect(await companyContract(bolt, no.running, NOW)).toBeNull();
  });
});

describe("what a customer reads of a contract", () => {
  it("the term, the cover, the promised times, the systems and the visits", async () => {
    expect(await companyContract(acme, no.running, NOW)).toMatchObject({
      kind: "CMC (comprehensive maintenance)",
      contractNo: "ACME/26",
      customerRef: "PO 77",
      allSites: false,
      sites: [`${P}Acme plant`],
      cover: { spareParts: "Included", labourTravel: "Labour and travel included", supportHours: "24 × 7", ticketIntake: "Service desk (portal, email and phone)", uptime: "99.5%", included: "Breakdown calls and cleaning.", exclusions: "Physical damage." },
      targets: [{ response: "30 min", onsite: "4 h", resolution: "1 d" }],
      items: [{ system: "CCTV", item: "Dome camera", quantity: 12, site: `${P}Acme plant` }],
    });
  });

  it("never a price, a remark or anything else of the desk's own", async () => {
    const all = JSON.stringify([await companyContract(acme, no.running, NOW), await companyContracts(acme, { skip: 0, take: 25, now: NOW })]);
    expect(all).not.toMatch(/SECRET/i);
    for (const figure of ["987654", "18.25", "4747", "5151", "6161", "QUARTERLY", "ARREARS", "NEGOTIATED"]) expect(all).not.toContain(figure);
  });

  it("a visit whose day passed has no date and is not called missed", () => {
    const v = (id: string, planned: string, done?: string) => ({ id, plannedFor: d(planned), doneOn: done ? d(done) : null, site: null });
    const out = customerVisits([v("late", "2026-11-15"), v("b", "2027-02-01"), v("today", "2026-12-27"), v("x", "2026-06-15", "2026-06-16"), v("y", "2026-09-15", "2026-09-15")], NOW);
    expect(out.coming.map((r) => [r.id, r.day])).toEqual([["today", d("2026-12-27")], ["b", d("2027-02-01")], ["late", null]]);
    expect(out.done.map((r) => [r.id, r.day])).toEqual([["y", d("2026-09-15")], ["x", d("2026-06-16")]]);
  });
});
