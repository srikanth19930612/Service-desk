// Phase 405: the search by one module, its field filters on requests, archived requests in a group
// of their own, consumables, software and maintenance, the "Show all" links, three more kinds in
// the Recent menu, and on the request list the references its search box reads and the created
// days its filter panel sets. Every part is asked as a person who may see the records and as one
// who may not: the new readers must refuse what the modules' own screens refuse.
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { softwareFilterOf } from "@/lib/assets/software-filter";
import type { CurrentUser } from "@/lib/auth/user-context";
import { contractFilterOf, contractFilterWhere } from "@/lib/contracts/list-filter";
import { contractWhereFor } from "@/lib/contracts/service";
import { CREATED_LAST_24_HOURS } from "@/lib/dashboards/inflow";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { firstWeekday } from "@/lib/instance";
import { prefixesOf } from "@/lib/maintenance/list";
import type { Grant } from "@/lib/permissions";
import { recentFor, recentTypeLabel, trackView } from "@/lib/recent";
import { appToday, createdBoxes, createdFromBoxes, createdSpan } from "@/lib/requests/created-span";
import { requestExportWhere } from "@/lib/requests/export-where";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { requestRefPrefixes } from "@/lib/requests/ref-prefixes";
import { createRequest, type Actor } from "@/lib/requests/service";
import { columnSearchIds } from "@/lib/requests/sort-ids";
import { effectiveTimeFilter } from "@/lib/requests/time-filter";
import { requestTimeFilterFor } from "@/lib/requests/time-filter-store";
import { globalSearch, searchEverything, type SearchGroup } from "@/lib/search";
import { getSetting } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";

const MARK = "@p405.int.test";
const P = "INTP405 ";
/** In every subject and name of this test, and nowhere else: a search for it finds this test's rows only. */
const WORDS = `${P}quokka`;
const SECRET = "P405-SECRET-KEY-77";
const BASE = 9_405_000;

type Person = { id: string; name: string; email: string };
const people = {} as Record<"tech" | "other" | "requester" | "asker", Person>;
const actor = (p: Person): Actor => ({ id: p.id, name: p.name, type: "user" });
const g = (module: string, action = "view", scope: Grant["scope"] = "ALL"): Grant => ({ module, action, scope });
const as = (p: Person, grants: Grant[], groupIds: string[] = []): CurrentUser => ({ id: p.id, email: p.email, name: p.name, userType: "TECHNICIAN", siteId: null, siteIds: [], groupIds, grants });
/** Everything the search reads, at full scope. */
const EVERYTHING = [g("requests"), g("problems"), g("changes"), g("releases"), g("solutions"), g("assets"), g("contracts"), g("purchases"), g("maintenance"), g("projects"), g("admin.users", "manage")];
const all = () => as(people.tech, EVERYTHING);

const requests = {} as Record<"jams" | "toner" | "plotter" | "elsewhere", { id: string; number: number; kind: "INCIDENT" | "SERVICE_REQUEST" }>;
let closedName = "";
let priorityName = "";
const made = { contractMine: "", contractOther: "", contractTrashed: "", poMine: "", poOther: "", poTrashed: "", solutionOpen: "", solutionShared: "", solutionTrashed: "", consumableMine: "", consumableOther: "", licence: "", schedule: "" };
let solutionNumbers = { open: 0, shared: 0, trashed: 0 };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.recentItem.deleteMany({ where: { userId: { in: uids } } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.maintenanceSchedule.deleteMany({ where: { name: { startsWith: P } } });
  await db.softwareLicense.deleteMany({ where: { name: { startsWith: P } } });
  await db.software.deleteMany({ where: { name: { startsWith: P } } });
  await db.consumable.deleteMany({ where: { name: { startsWith: P } } });
  await db.contract.deleteMany({ where: { name: { startsWith: P } } });
  await db.purchaseOrder.deleteMany({ where: { title: { startsWith: P } } });
  await db.solution.deleteMany({ where: { title: { startsWith: P } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

/** Noon of a day in the desk's time zone: inside that day wherever the server's clock is. */
const noon = (day: string) => DateTime.fromISO(`${day}T12:00`, { zone: appTimeZone() }).toJSDate();
const mine = (rows: { title: string }[]) => rows.map((h) => h.title.replace(P, "")).sort();
const groupOf = (groups: SearchGroup[], key: string) => groups.find((x) => x.key === key);
const titles = async (user: CurrentUser, q: string, key: string, module?: string) => mine(groupOf(await globalSearch(user, q, 25, module ? { module } : {}), key)?.hits ?? []);

/** The request list an address opens, as its page reads it for this person: this test's subjects in it. */
async function listed(href: string, user: CurrentUser) {
  const url = new URL(href, "http://x.invalid");
  expect(url.pathname).toBe("/requests");
  const p = parseListParams(Object.fromEntries(url.searchParams));
  const time = effectiveTimeFilter(p, p.range ? "all" : await requestTimeFilterFor(user.id));
  const where = buildListWhere(user, { ...p, ...time }, new Date(), {
    searchIds: await columnSearchIds(p.cs),
    firstWeekday: await firstWeekday(),
    ...(p.q ? { refPrefixes: await requestRefPrefixes() } : {}),
  });
  if (!where) return null;
  const rows = await db.request.findMany({ where: { AND: [where, { subject: { startsWith: P } }] }, select: { subject: true } });
  return rows.map((r) => r.subject.replace(P, "")).sort();
}

beforeAll(async () => {
  await cleanup();
  for (const [key, userType] of [
    ["tech", "TECHNICIAN"],
    ["other", "TECHNICIAN"],
    ["requester", "REQUESTER"],
    ["asker", "REQUESTER"],
  ] as const) {
    const u = await db.user.create({ data: { email: `${key}${MARK}`, name: `P405 ${key}`, userType } });
    people[key] = { id: u.id, name: u.name, email: u.email };
  }
  const closed = await db.status.findUniqueOrThrow({ where: { systemKey: "closed" } });
  closedName = closed.name;
  const priority = await db.priority.findFirstOrThrow({ orderBy: { name: "asc" } });
  priorityName = priority.name;

  // Four requests: two live, two archived; one of each is the technician's own, the other is not.
  const request = async (key: keyof typeof requests, subject: string, by: Person, requester: Person, technician: Person, day: string, data: Prisma.RequestUncheckedUpdateInput = {}) => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${WORDS} ${subject}`, requesterId: requester.id, technicianId: technician.id }, actor(by), { source: "console" });
    await db.request.update({ where: { id: r.id }, data: { createdAt: noon(day), priorityId: null, ...data } });
    requests[key] = { id: r.id, number: r.number, kind: "INCIDENT" };
  };
  await request("jams", "printer jams", people.tech, people.requester, people.tech, "2019-03-10", { priorityId: priority.id });
  await request("toner", "toner low", people.other, people.asker, people.other, "2019-03-12", { statusId: closed.id });
  await request("plotter", "old plotter", people.tech, people.requester, people.tech, "2019-03-11", { archivedAt: new Date() });
  await request("elsewhere", "filed elsewhere", people.other, people.asker, people.other, "2019-03-11", { archivedAt: new Date() });

  // Stock, software, a schedule, contracts, orders and articles, each with one the technician did not make.
  made.consumableMine = (await db.consumable.create({ data: { name: `${WORDS} toner cartridge`, category: "Printing", createdById: people.tech.id } })).id;
  made.consumableOther = (await db.consumable.create({ data: { name: `${WORDS} drum unit`, category: "Printing", createdById: people.other.id } })).id;
  const software = await db.software.create({ data: { name: `${WORDS} design suite` } });
  await db.software.create({ data: { name: `${WORDS} retired tool`, isActive: false } });
  made.licence = (await db.softwareLicense.create({ data: { softwareId: software.id, name: `${WORDS} studio seats`, licenseKey: SECRET } })).id;
  made.schedule = (await db.maintenanceSchedule.create({ data: { number: BASE + 201, name: `${WORDS} weekly backup`, subject: "Check the backup", requesterId: people.requester.id, startsAt: new Date() } })).id;

  const contract = (n: number, name: string, data: Partial<Prisma.ContractUncheckedCreateInput> = {}) =>
    db.contract.create({ data: { number: BASE + n, name: `${WORDS} ${name}`, startDate: new Date("2019-01-01T00:00:00Z"), ...data } });
  made.contractMine = (await contract(1, "printer lease", { ownerId: people.tech.id })).id;
  made.contractOther = (await contract(2, "copier lease", { ownerId: people.other.id, createdById: people.other.id })).id;
  made.contractTrashed = (await contract(3, "old lease", { ownerId: people.tech.id, isDeleted: true, deletedAt: new Date() })).id;

  const order = (n: number, title: string, by: Person, data: Partial<Prisma.PurchaseOrderUncheckedCreateInput> = {}) =>
    db.purchaseOrder.create({ data: { number: BASE + 100 + n, title: `${WORDS} ${title}`, requestedById: by.id, ...data } });
  made.poMine = (await order(1, "laptops", people.tech)).id;
  made.poOther = (await order(2, "monitors", people.other)).id;
  made.poTrashed = (await order(3, "old docks", people.tech, { deletedAt: new Date() })).id;

  const solution = async (title: string, data: Partial<Prisma.SolutionUncheckedCreateInput> = {}) => {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('solution_number_seq')`;
    return db.solution.create({ data: { number: Number(nextval), title: `${WORDS} ${title}`, content: "Restart the spooler.", authorId: people.other.id, status: "APPROVED", ...data } });
  };
  const open = await solution("clear a jam");
  const shared = await solution("reset the fuser", { sharedGroupIds: ["p405-another-group"] });
  const trashed = await solution("retired steps", { isDeleted: true, deletedAt: new Date() });
  made.solutionOpen = open.id;
  made.solutionShared = shared.id;
  made.solutionTrashed = trashed.id;
  solutionNumbers = { open: open.number, shared: shared.number, trashed: trashed.number };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("searching one module", () => {
  it("searches every module the person may view, and the one module asked for alone", async () => {
    const everywhere = (await globalSearch(all(), WORDS, 25)).map((x) => x.key);
    for (const key of ["requests", "archived", "consumables", "software", "contracts", "purchases", "maintenance"]) expect(everywhere, key).toContain(key);

    const one = await searchEverything(all(), WORDS, 25, { module: "contracts" });
    expect(one.module).toBe("contracts");
    expect(one.groups.map((x) => x.key)).toEqual(["contracts"]);
    expect(mine(one.groups[0].hits)).toEqual(["quokka copier lease", "quokka printer lease"]);
  });

  it("shows more of a module searched alone, and says when more match than it shows", async () => {
    const [few] = await globalSearch(all(), WORDS, 1, { module: "contracts" });
    expect(few.hits).toHaveLength(1);
    expect(few.more).toBe(true);
    const [every] = await globalSearch(all(), WORDS, 25, { module: "contracts" });
    expect(every.hits).toHaveLength(2);
    expect(every.more).toBe(false);
  });

  it("gives nothing for a module the person may not view: asking for it never widens the search", async () => {
    const requestsOnly = as(people.tech, [g("requests")]);
    for (const name of ["contracts", "purchases", "consumables", "software", "maintenance", "people", "solutions"]) {
      const found = await searchEverything(requestsOnly, WORDS, 25, { module: name });
      expect(found.groups, name).toEqual([]);
    }
    // And without a module, only what they may view.
    expect((await globalSearch(requestsOnly, WORDS, 25)).map((x) => x.key).sort()).toEqual(["archived", "requests"]);
  });

  it("gives nothing for a module that does not exist", async () => {
    for (const name of ["everything", "Requests", "__proto__", "requests,contracts"]) {
      expect((await searchEverything(all(), WORDS, 25, { module: name })).groups, name).toEqual([]);
    }
  });

  it("gives nothing to a person with no permissions at all", async () => {
    expect(await globalSearch(as(people.tech, []), WORDS, 25)).toEqual([]);
    expect(await globalSearch(as(people.tech, []), `${WORDS} status: ${closedName}`, 25)).toEqual([]);
  });
});

describe("archived requests", () => {
  it("are found in a group of their own, never among the live requests", async () => {
    expect(await titles(all(), WORDS, "requests")).toEqual(["quokka printer jams", "quokka toner low"]);
    expect(await titles(all(), WORDS, "archived")).toEqual(["quokka filed elsewhere", "quokka old plotter"]);
    expect(await titles(all(), WORDS, "archived", "archived")).toEqual(["quokka filed elsewhere", "quokka old plotter"]);
    expect(await titles(all(), WORDS, "requests", "archived")).toEqual([]);
  });

  it("stay within the person's request scope", async () => {
    const own = as(people.tech, [g("requests", "view", "OWN")]);
    expect(await titles(own, WORDS, "archived")).toEqual(["quokka old plotter"]);
    expect(await titles(own, WORDS, "requests")).toEqual(["quokka printer jams"]);
    // By its number too: a reference does not reach past the scope.
    const settings = await getSetting("requests");
    const ref = formatRef(requests.elsewhere, settings);
    expect(await globalSearch(own, ref, 25)).toEqual([]);
    expect(mine(groupOf(await globalSearch(all(), ref, 25), "archived")?.hits ?? [])).toEqual(["quokka filed elsewhere"]);
  });

  it("need the requests permission", async () => {
    const noRequests = as(people.tech, [g("assets"), g("contracts")]);
    expect(groupOf(await globalSearch(noRequests, WORDS, 25), "archived")).toBeUndefined();
    expect((await searchEverything(noRequests, WORDS, 25, { module: "archived" })).groups).toEqual([]);
  });

  it("link to the archived view of the request list, which holds them", async () => {
    const archived = groupOf(await globalSearch(all(), WORDS, 25), "archived")!;
    expect(new URL(archived.listHref!, "http://x.invalid").searchParams.get("view")).toBe("archived");
    expect(await listed(archived.listHref!, all())).toEqual(["quokka filed elsewhere", "quokka old plotter"]);
    const own = as(people.tech, [g("requests", "view", "OWN")]);
    expect(await listed(archived.listHref!, own)).toEqual(["quokka old plotter"]);
  });
});

describe("field filters on requests", () => {
  it("narrow by status, requester, priority and request number", async () => {
    expect(await titles(all(), `${WORDS} status: ${closedName}`, "requests")).toEqual(["quokka toner low"]);
    expect(await titles(all(), `${WORDS} requester: ${people.asker.name}`, "requests")).toEqual(["quokka toner low"]);
    expect(await titles(all(), `${WORDS} requester: ${people.asker.email}`, "requests")).toEqual(["quokka toner low"]);
    expect(await titles(all(), `${WORDS} requester: ${people.asker.name}`, "archived")).toEqual(["quokka filed elsewhere"]);
    expect(await titles(all(), `${WORDS} priority: "${priorityName}"`, "requests")).toEqual(["quokka printer jams"]);
    expect(await titles(all(), `${WORDS} requester: nobody-of-that-name-zz`, "requests")).toEqual([]);
    // A filter is a search of its own: no other words are needed.
    const settings = await getSetting("requests");
    const found = await searchEverything(all(), `request id: ${formatRef(requests.toner, settings)}`, 25);
    expect(found.parsed.words).toBe("");
    expect(found.groups.map((x) => x.key)).toEqual(["requests"]);
    expect(mine(found.groups[0].hits)).toEqual(["quokka toner low"]);
  });

  it("narrow by the day a request was created: a day, after, before and between", async () => {
    expect(await titles(all(), `${WORDS} created date: 2019-03-12`, "requests")).toEqual(["quokka toner low"]);
    expect(await titles(all(), `${WORDS} created date before: 2019-03-11`, "requests")).toEqual(["quokka printer jams"]);
    expect(await titles(all(), `${WORDS} created date after: 2019-03-11`, "requests")).toEqual(["quokka toner low"]);
    expect(await titles(all(), `${WORDS} created date between: 2019-03-10..2019-03-11`, "requests")).toEqual(["quokka printer jams"]);
    expect(await titles(all(), `${WORDS} created date between: 2019-03-10..2019-03-11`, "archived")).toEqual(["quokka filed elsewhere", "quokka old plotter"]);
    expect(await titles(all(), `${WORDS} created date after: 2019-03-10 created date before: 2019-03-12`, "requests")).toEqual([]);
    expect(await titles(all(), `${WORDS} created date after: 2019-03-10 created date before: 2019-03-12`, "archived")).toEqual(["quokka filed elsewhere", "quokka old plotter"]);
  });

  it("combine, and stay within the person's request scope", async () => {
    const own = as(people.tech, [g("requests", "view", "OWN")]);
    expect(await titles(own, `${WORDS} status: ${closedName}`, "requests")).toEqual([]);
    expect(await titles(own, `${WORDS} requester: ${people.asker.name}`, "archived")).toEqual([]);
    expect(await titles(own, `${WORDS} created date between: 2019-03-01..2019-03-31`, "requests")).toEqual(["quokka printer jams"]);
    const settings = await getSetting("requests");
    expect(await globalSearch(own, `request id: ${formatRef(requests.toner, settings)}`, 25)).toEqual([]);
    expect(await titles(all(), `${WORDS} status: ${closedName} created date: 2019-03-10`, "requests")).toEqual([]);
  });

  it("search requests only: no other module answers a filtered search", async () => {
    // A consumable carries the same words; the filter keeps the search to requests.
    const found = await searchEverything(all(), `${WORDS} created date between: 2019-03-01..2019-03-31`, 25);
    expect(found.groups.map((x) => x.key).sort()).toEqual(["archived", "requests"]);
    expect(found.filtersUnused).toBe(false);
    expect(found.parsed.applied).toEqual(["Created from 1 Mar 2019 to 31 Mar 2019"]);
  });

  it("say so when the chosen module does not take them, and search nothing there", async () => {
    const found = await searchEverything(all(), `${WORDS} status: ${closedName}`, 25, { module: "contracts" });
    expect(found.groups).toEqual([]);
    expect(found.filtersUnused).toBe(true);
    // The same filter with a module that takes it.
    const archived = await searchEverything(all(), `${WORDS} requester: ${people.asker.name}`, 25, { module: "archived" });
    expect(archived.filtersUnused).toBe(false);
    expect(archived.groups.map((x) => x.key)).toEqual(["archived"]);
  });

  it("search nothing when a filter cannot be read, and say which", async () => {
    for (const q of [`${WORDS} status:`, `${WORDS} created date: someday`, `${WORDS} request id: printer`, `${WORDS} created date after: today`]) {
      const found = await searchEverything(all(), q, 25);
      expect(found.groups, q).toEqual([]);
      expect(found.parsed.errors.length, q).toBeGreaterThan(0);
    }
  });

  it("leave a query without a known filter name as words", async () => {
    const found = await searchEverything(all(), `${WORDS} printer: jams`, 25);
    expect(found.parsed.applied).toEqual([]);
    expect(found.parsed.words).toBe(`${WORDS} printer: jams`);
  });

  it("link to the request list with the same filters, which holds what was found", async () => {
    const queries = [
      `${WORDS} status: ${closedName}`,
      `${WORDS} requester: ${people.asker.name}`,
      `${WORDS} priority: "${priorityName}"`,
      `${WORDS} created date between: 2019-03-10..2019-03-11`,
      `${WORDS} created date after: 2019-03-11`,
      `${WORDS} created date before: 2019-03-11`,
    ];
    for (const user of [all(), as(people.tech, [g("requests", "view", "OWN")])]) {
      for (const q of queries) {
        for (const group of await globalSearch(user, q, 25)) {
          // The list's box also reads requester names, so it may hold more; never fewer, and here the same.
          expect(await listed(group.listHref!, user), `${q} / ${group.key}`).toEqual(mine(group.hits));
        }
      }
    }
  });

  it("write the filters into the link as the list's own column searches and created days", async () => {
    const [group] = await globalSearch(all(), `${WORDS} priority: "${priorityName}" created date before: 2019-03-11`, 25, { module: "requests" });
    const sp = new URL(group.listHref!, "http://x.invalid").searchParams;
    expect(sp.get("view")).toBe("all");
    expect(sp.get("range")).toBe("all");
    expect(sp.get("q")).toBe(WORDS.trim());
    expect(sp.get("cs_priority")).toBe(priorityName);
    expect(sp.get("created")).toBe("2000-01-01..2019-03-10");
    // Priority is not a default column: the link brings it, so its search box shows the filter.
    expect(sp.getAll("col")).toContain("priority");
    // A search without filters keeps the list's default columns out of the address.
    const [plain] = await globalSearch(all(), WORDS, 25, { module: "requests" });
    expect(new URL(plain.listHref!, "http://x.invalid").searchParams.getAll("col")).toEqual([]);
  });
});

describe("consumables, software and maintenance", () => {
  it("finds consumables by name and category within the person's assets scope", async () => {
    expect(await titles(all(), WORDS, "consumables")).toEqual(["quokka drum unit", "quokka toner cartridge"]);
    const group = groupOf(await globalSearch(all(), WORDS, 25), "consumables")!;
    expect(group.hits.map((h) => h.href).sort()).toEqual([`/assets/consumables/${made.consumableMine}`, `/assets/consumables/${made.consumableOther}`].sort());
    expect(group.listHref).toBe(`/assets/consumables?q=${encodeURIComponent(WORDS.trim())}`);
    // Own scope: the stock the person added. No assets permission: no group, alone or among all.
    const own = as(people.tech, [g("assets", "view", "OWN")]);
    expect(await titles(own, WORDS, "consumables")).toEqual(["quokka toner cartridge"]);
    expect(await titles(own, WORDS, "consumables", "consumables")).toEqual(["quokka toner cartridge"]);
    const none = as(people.tech, [g("requests"), g("contracts")]);
    expect(groupOf(await globalSearch(none, WORDS, 25), "consumables")).toBeUndefined();
    expect((await searchEverything(none, WORDS, 25, { module: "consumables" })).groups).toEqual([]);
  });

  it("finds software titles and licences by name, for people who may view assets", async () => {
    const group = groupOf(await globalSearch(all(), WORDS, 25), "software")!;
    // The retired title is left out, as the software page leaves it out.
    expect(mine(group.hits)).toEqual(["quokka design suite", "quokka studio seats"]);
    expect(group.hits.find((h) => h.ref === "Licence")?.href).toBe(`/assets/software/licenses/${made.licence}`);
    const title = group.hits.find((h) => h.ref === "Title")!;
    expect(softwareFilterOf(Object.fromEntries(new URL(title.href, "http://x.invalid").searchParams)).q).toBe(`${WORDS} design suite`);
    expect(softwareFilterOf(Object.fromEntries(new URL(group.listHref!, "http://x.invalid").searchParams)).q).toBe(WORDS.trim());

    const none = as(people.tech, [g("requests"), g("contracts"), g("maintenance")]);
    expect(groupOf(await globalSearch(none, WORDS, 25), "software")).toBeUndefined();
    expect((await searchEverything(none, WORDS, 25, { module: "software" })).groups).toEqual([]);
  });

  it("never matches or returns a licence key", async () => {
    expect(await globalSearch(all(), SECRET, 25)).toEqual([]);
    expect(await globalSearch(all(), SECRET.slice(0, 11), 25, { module: "software" })).toEqual([]);
    expect(JSON.stringify(await globalSearch(all(), WORDS, 25))).not.toContain(SECRET);
  });

  it("finds maintenance schedules by name, subject and reference, with the maintenance permission", async () => {
    const group = groupOf(await globalSearch(all(), WORDS, 25), "maintenance")!;
    expect(mine(group.hits)).toEqual(["quokka weekly backup"]);
    expect(group.hits[0].href).toBe(`/maintenance/${made.schedule}`);
    // The list shows one kind at a time: one link per kind that has a match.
    expect(group.listHref).toBeUndefined();
    expect(group.listLinks).toEqual([{ label: "Requests maintenance", href: `/maintenance?module=requests&q=${encodeURIComponent(WORDS.trim())}` }]);

    const prefixes = prefixesOf(await getSetting("maintenance"));
    const byRef = await globalSearch(all(), `${prefixes.REQUEST}${BASE + 201}`, 25);
    expect(byRef[0].key).toBe("maintenance");
    expect(byRef[0].hits.map((h) => h.href)).toEqual([`/maintenance/${made.schedule}`]);
    // Numbers run per kind: the same number under another kind's prefix is another schedule.
    const otherKind = groupOf(await globalSearch(all(), `${prefixes.CHANGE}${BASE + 201}`, 25), "maintenance");
    expect(otherKind?.hits.map((h) => h.href) ?? []).not.toContain(`/maintenance/${made.schedule}`);

    const none = as(people.tech, [g("requests"), g("assets")]);
    expect(groupOf(await globalSearch(none, WORDS, 25), "maintenance")).toBeUndefined();
    expect((await searchEverything(none, WORDS, 25, { module: "maintenance" })).groups).toEqual([]);
  });
});

describe("the link from a group to its module's list", () => {
  it("is on every group, with the words of the search", async () => {
    for (const group of await globalSearch(all(), WORDS, 25)) {
      const links = group.listLinks?.map((l) => l.href) ?? [group.listHref];
      expect(links.length, group.key).toBeGreaterThan(0);
      for (const href of links) {
        expect(href, group.key).toMatch(/^\/[a-z]/);
        expect(new URL(href!, "http://x.invalid").searchParams.get("q"), group.key).toBe(WORDS.trim());
      }
    }
  });

  it("opens a contract list that holds the contracts found, for this person", async () => {
    for (const user of [all(), as(people.tech, [g("contracts", "view", "OWN")])]) {
      const group = groupOf(await globalSearch(user, WORDS, 25), "contracts")!;
      const url = new URL(group.listHref!, "http://x.invalid");
      expect(url.pathname).toBe("/contracts");
      const filter = contractFilterWhere(contractFilterOf(Object.fromEntries(url.searchParams)));
      const rows = await db.contract.findMany({ where: { AND: [contractWhereFor(user, "view")!, ...filter] }, select: { name: true } });
      expect(rows.map((r) => r.name.replace(P, "")).sort()).toEqual(mine(group.hits));
    }
    // The trashed contract is in neither, and a narrow scope sees its own contract only.
    expect(await titles(all(), WORDS, "contracts")).toEqual(["quokka copier lease", "quokka printer lease"]);
    expect(await titles(as(people.tech, [g("contracts", "view", "OWN")]), WORDS, "contracts")).toEqual(["quokka printer lease"]);
  });

  it("finds a contract by its number in the list's own search, with or without its prefix", async () => {
    const { contractPrefix } = await getSetting("operations");
    for (const q of [`${contractPrefix}${BASE + 1}`, String(BASE + 1)]) {
      const rows = await db.contract.findMany({ where: { AND: [contractWhereFor(all(), "view")!, ...contractFilterWhere(contractFilterOf({ q }))] }, select: { id: true } });
      expect(rows.map((r) => r.id), q).toEqual([made.contractMine]);
    }
    // No words: the list is not narrowed.
    expect(contractFilterWhere(contractFilterOf({}))).toEqual([]);
  });

  it("lists people apart, technicians and requesters, for user managers only", async () => {
    const group = groupOf(await globalSearch(all(), MARK, 25), "people")!;
    expect(group.hits).toHaveLength(4);
    expect(group.listLinks).toEqual([
      { label: "Technicians", href: `/admin/users?q=${encodeURIComponent(MARK)}` },
      { label: "Requesters", href: `/admin/users?type=REQUESTER&q=${encodeURIComponent(MARK)}` },
    ]);
    const requestersOnly = groupOf(await globalSearch(all(), `asker${MARK}`, 25), "people")!;
    expect(requestersOnly.listLinks).toEqual([{ label: "Requesters", href: `/admin/users?type=REQUESTER&q=${encodeURIComponent(`asker${MARK}`)}` }]);
    const notManager = as(people.tech, EVERYTHING.filter((x) => x.module !== "admin.users"));
    expect(groupOf(await globalSearch(notManager, MARK, 25), "people")).toBeUndefined();
    expect((await searchEverything(notManager, MARK, 25, { module: "people" })).groups).toEqual([]);
  });
});

describe("recent items: solutions, contracts and purchase orders", () => {
  const hrefs = async (user: CurrentUser) => (await recentFor(user)).map((e) => e.href);

  it("lists them with their reference, newest first", async () => {
    await db.recentItem.deleteMany({ where: { userId: people.tech.id } });
    await trackView(people.tech.id, "Solution", made.solutionOpen);
    await trackView(people.tech.id, "Contract", made.contractMine);
    await trackView(people.tech.id, "PurchaseOrder", made.poMine);
    const entries = await recentFor(all());
    expect(entries.map((e) => e.href)).toEqual([`/purchases/${made.poMine}`, `/contracts/${made.contractMine}`, `/solutions/${solutionNumbers.open}`]);
    expect(entries.map((e) => recentTypeLabel(e.type))).toEqual(["Purchase order", "Contract", "Solution"]);
    const ops = await getSetting("operations");
    expect(entries[0].label).toBe(`${ops.purchasePrefix}${BASE + 101} ${WORDS} laptops`);
    expect(entries[1].label).toBe(`${ops.contractPrefix}${BASE + 1} ${WORDS} printer lease`);
    expect(entries[2].label).toContain(`${WORDS} clear a jam`);
  });

  it("drops a record the person may not open, whatever they opened before", async () => {
    await db.recentItem.deleteMany({ where: { userId: people.tech.id } });
    for (const [type, id] of [
      ["Solution", made.solutionOpen],
      ["Solution", made.solutionShared],
      ["Solution", made.solutionTrashed],
      ["Contract", made.contractMine],
      ["Contract", made.contractOther],
      ["Contract", made.contractTrashed],
      ["PurchaseOrder", made.poMine],
      ["PurchaseOrder", made.poOther],
      ["PurchaseOrder", made.poTrashed],
    ] as const) {
      await trackView(people.tech.id, type, id);
    }
    // Full scope: everything but the trash, and the article shared with a group that is not theirs.
    expect((await hrefs(as(people.tech, [g("solutions"), g("contracts"), g("purchases")]))).sort()).toEqual(
      [`/solutions/${solutionNumbers.open}`, `/contracts/${made.contractMine}`, `/contracts/${made.contractOther}`, `/purchases/${made.poMine}`, `/purchases/${made.poOther}`].sort(),
    );
    // A member of that group reads the shared article; so does someone who approves solutions.
    expect(await hrefs(as(people.tech, [g("solutions")], ["p405-another-group"]))).toContain(`/solutions/${solutionNumbers.shared}`);
    expect(await hrefs(as(people.tech, [g("solutions"), g("solutions", "approve")]))).toContain(`/solutions/${solutionNumbers.shared}`);
    expect(await hrefs(as(people.tech, [g("solutions"), g("solutions", "approve")]))).not.toContain(`/solutions/${solutionNumbers.trashed}`);
    // Own scope: their own contract and order only.
    expect((await hrefs(as(people.tech, [g("contracts", "view", "OWN"), g("purchases", "view", "OWN")]))).sort()).toEqual([`/contracts/${made.contractMine}`, `/purchases/${made.poMine}`].sort());
    // No permission on a module: none of its records, though they are still in the person's history.
    expect(await hrefs(as(people.tech, [g("requests")]))).toEqual([]);
    expect(await hrefs(as(people.tech, [g("purchases")]))).toEqual(expect.arrayContaining([`/purchases/${made.poMine}`]));
    expect((await hrefs(as(people.tech, [g("purchases")]))).some((h) => h.startsWith("/contracts/") || h.startsWith("/solutions/"))).toBe(false);
    expect(await db.recentItem.count({ where: { userId: people.tech.id } })).toBe(9);
  });

  it("keeps one history per person", async () => {
    expect(await recentFor(as(people.other, EVERYTHING))).toEqual([]);
  });
});

describe("the request list's search box", () => {
  const found = async (user: CurrentUser, q: string, prefixes?: string[]) => {
    const where = buildListWhere(user, parseListParams({ view: "all", range: "all", q }), new Date(), prefixes ? { refPrefixes: prefixes } : {});
    if (!where) return null;
    return (await db.request.findMany({ where: { AND: [where, { subject: { startsWith: P } }] }, select: { subject: true } })).map((r) => r.subject.replace(P, "")).sort();
  };

  it("reads the references the global search reads", async () => {
    const prefixes = await requestRefPrefixes();
    const settings = await getSetting("requests");
    const letters = settings.incidentPrefix.replace(/[^a-z]/gi, "");
    const n = requests.jams.number;
    // The plain number as before (it may also be read as text in a subject, so only its request is asked for).
    expect(await found(all(), String(n), prefixes)).toContain("quokka printer jams");
    for (const q of [`#${n}`, `# ${n}`, ...(letters ? [`${settings.incidentPrefix}${n}`, `${letters} ${n}`, `${letters.toLowerCase()}${n}`, `${letters.toLowerCase()} #${n}`] : [])]) {
      expect(await found(all(), q, prefixes), q).toEqual(["quokka printer jams"]);
    }
    // Without the request prefixes only the forms that need none are read.
    expect(await found(all(), `#${n}`)).toEqual(["quokka printer jams"]);
    if (letters) expect(await found(all(), `${letters} ${n}`)).toEqual([]);
    // Letters that are no request prefix stay words: "floor 3" is not request 3.
    expect(await found(all(), `floor ${n}`, prefixes)).toEqual([]);
    expect(await found(all(), `zzq ${n}`, prefixes)).toEqual([]);
    // Words still search the subject.
    expect(await found(all(), WORDS, prefixes)).toEqual(["quokka printer jams", "quokka toner low"]);
  });

  it("does not reach past the person's scope by number", async () => {
    const prefixes = await requestRefPrefixes();
    const own = as(people.tech, [g("requests", "view", "OWN")]);
    expect(await found(own, `#${requests.toner.number}`, prefixes)).toEqual([]);
    expect(await found(own, `#${requests.jams.number}`, prefixes)).toEqual(["quokka printer jams"]);
    expect(await found(as(people.tech, []), `#${requests.jams.number}`, prefixes)).toBeNull();
  });

  it("exports the rows a reference shows", async () => {
    const settings = await getSetting("requests");
    const letters = settings.incidentPrefix.replace(/[^a-z]/gi, "");
    const sp = new URLSearchParams({ view: "all", range: "all", q: letters ? `${letters} ${requests.jams.number}` : `#${requests.jams.number}` });
    const exported = await requestExportWhere(all(), sp);
    const rows = await db.request.findMany({ where: { AND: [exported!.where, { subject: { startsWith: P } }] }, select: { subject: true } });
    expect(rows.map((r) => r.subject.replace(P, ""))).toEqual(["quokka printer jams"]);
  });
});

describe("created from and to in the request list's filter panel", () => {
  const today = appToday();

  it("writes one value the list reads back into the two boxes", () => {
    for (const [from, to] of [
      ["2019-03-10", "2019-03-11"],
      ["2019-03-11", "2019-03-10"],
      ["2019-03-12", ""],
      ["", "2019-03-10"],
      ["2019-03-11", "2019-03-11"],
    ]) {
      const value = createdSpan(from, to, today);
      // The list's own parser keeps it as written: links, saved views and the export read it unchanged.
      expect(parseListParams({ created: value }).created, `${from} / ${to}`).toBe(value);
      expect(createdBoxes(value), `${from} / ${to}`).not.toBeNull();
    }
    // The Home dashboard's "last 24 hours" is a value of another kind: the boxes leave it alone.
    expect(parseListParams({ created: CREATED_LAST_24_HOURS }).created).toBe(CREATED_LAST_24_HOURS);
    expect(createdFromBoxes(CREATED_LAST_24_HOURS, "", "", today)).toBe(CREATED_LAST_24_HOURS);
  });

  it("holds the requests created on those days, both ends included, in the list and in its export", async () => {
    const cases: [string, string, string[], string[]][] = [
      ["2019-03-10", "2019-03-11", ["quokka printer jams"], ["quokka filed elsewhere", "quokka old plotter"]],
      ["2019-03-11", "2019-03-10", ["quokka printer jams"], ["quokka filed elsewhere", "quokka old plotter"]],
      ["2019-03-12", "2019-03-12", ["quokka toner low"], []],
      ["", "2019-03-10", ["quokka printer jams"], []],
      ["2019-03-11", "", ["quokka toner low"], ["quokka filed elsewhere", "quokka old plotter"]],
    ];
    for (const [from, to, live, archived] of cases) {
      const created = createdSpan(from, to, today);
      for (const [view, expected] of [
        ["all", live],
        ["archived", archived],
      ] as const) {
        const sp = new URLSearchParams({ view, range: "all", created });
        expect(await listed(`/requests?${sp.toString()}`, all()), `${from} / ${to} / ${view}`).toEqual(expected);
        const exported = await requestExportWhere(all(), sp);
        const rows = await db.request.findMany({ where: { AND: [exported!.where, { subject: { startsWith: P } }] }, select: { subject: true } });
        expect(rows.map((r) => r.subject.replace(P, "")).sort(), `export ${from} / ${to} / ${view}`).toEqual(expected);
      }
    }
  });

  it("stays within the person's scope", async () => {
    const own = as(people.tech, [g("requests", "view", "OWN")]);
    const sp = new URLSearchParams({ view: "all", range: "all", created: createdSpan("2019-03-01", "2019-03-31", today) });
    expect(await listed(`/requests?${sp.toString()}`, own)).toEqual(["quokka printer jams"]);
    expect(await listed(`/requests?${sp.toString()}`, as(people.tech, []))).toBeNull();
  });

  it("is the value the search's created filters write", async () => {
    const [group] = await globalSearch(all(), `${WORDS} created date between: 2019-03-10..2019-03-11`, 25, { module: "requests" });
    expect(new URL(group.listHref!, "http://x.invalid").searchParams.get("created")).toBe(createdSpan("2019-03-10", "2019-03-11", today));
  });
});
