// Phase 356: the portal request list's controls. Its columns are the list's own plus the
// properties the requester's request page shows; each person keeps their own choice and density
// under the list's own key; a sort is taken only for a column the person is offered, and whatever
// the sort, a page holds only requests of the view the person is on.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { isColumnList } from "@/lib/list-columns";
import { isDensityList } from "@/lib/list-density";
import { isRefreshList } from "@/lib/list-refresh";
import { listDensityFor, saveListDensity } from "@/lib/list-refresh-store";
import { pageSizeOf } from "@/lib/list-table";
import { colleagueRequests, ownTabWhere, portalStatus } from "@/lib/portal";
import {
  headSort,
  headWay,
  PORTAL_PAGE_SIZE,
  PORTAL_PAGE_SIZES,
  PORTAL_REQUEST_LIST,
  PORTAL_SORTS,
  portalLayoutColumns,
  portalListKeep,
  portalListKeepOf,
  portalSortOf,
  portalSortsFor,
  type PortalSortKey,
} from "@/lib/portal-request-list";
import { portalListColumns, portalRequestRows, savePortalListColumns } from "@/lib/portal-request-list-store";
import { parsePortalRequestPage, PORTAL_PROPERTIES } from "@/lib/portal-request-page";
import { portalViewState } from "@/lib/portal-views";
import { createRequest } from "@/lib/requests/service";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p356.int.test";
const P = "INTP356 ";
type Who = { id: string; name: string; type: "user" };
const by = (u: { id: string; name: string }): Who => ({ id: u.id, name: u.name, type: "user" });
let alice: Who;
let bob: Who;
let carol: Who;
let amy: Who;
let zed: Who;
let before: { page: Awaited<ReturnType<typeof getSetting<"portalRequestPage">>>; portal: Awaited<ReturnType<typeof getSetting<"portal">>> };
const mine: string[] = [];
const bobs: string[] = [];
const carols: string[] = [];

async function cleanup() {
  const uids = (await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } })).map((u) => u.id);
  const rids = (await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } })).map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: rids } }, { actorId: { in: uids } }] } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.notification.deleteMany({ where: { userId: { in: uids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.savedView.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
}

const layout = (properties: string[]) => ({ layout: parsePortalRequestPage({ properties, cards: ["requester", "properties"], requesterCard: true }) });
const raise = async (who: Who, subject: string) => (await createRequest({ kind: "INCIDENT", subject: `${P}${subject}`, description: "Laptop", requesterId: who.id }, who, { source: "portal" })).id;
const ALL_COLUMNS = PORTAL_PROPERTIES.map(([k]) => k as string);
const list = (where: Parameters<typeof portalRequestRows>[0]["where"], sort: PortalSortKey | null, dir: "asc" | "desc", page = 1, size = 100) =>
  portalRequestRows({ where, sort, dir, page, size, columns: ALL_COLUMNS });

beforeAll(async () => {
  await cleanup();
  before = { page: await getSetting("portalRequestPage"), portal: await getSetting("portal") };
  await saveSetting("portal", { ...before.portal, showDepartmentRequests: true });
  const desk = await db.department.create({ data: { name: `${P}Desk` } });
  const other = await db.department.create({ data: { name: `${P}Other` } });
  const make = async (key: string, name: string, departmentId: string | null, userType: "REQUESTER" | "TECHNICIAN" = "REQUESTER") =>
    by(await db.user.create({ data: { email: `${key}${MARK}`, name, userType, departmentId } }));
  alice = await make("alice", "P356 Alice", desk.id);
  bob = await make("bob", "P356 Bob", desk.id);
  carol = await make("carol", "P356 Carol", other.id);
  amy = await make("amy", "P356 Amy", null, "TECHNICIAN");
  zed = await make("zed", "P356 Zed", null, "TECHNICIAN");
  for (const s of ["delta printer", "alpha", "echo", "bravo printer", "charlie"]) mine.push(await raise(alice, s));
  for (const s of ["bob one printer", "bob two"]) bobs.push(await raise(bob, s));
  carols.push(await raise(carol, "carol printer"));
  // Whatever the service worked out, the departments here are the test's own.
  await db.request.updateMany({ where: { id: { in: [...mine, ...bobs] } }, data: { departmentId: desk.id } });
  await db.request.updateMany({ where: { id: { in: carols } }, data: { departmentId: other.id } });
  // delta → Zed, alpha → Amy, the rest unassigned.
  await db.request.update({ where: { id: mine[0] }, data: { technicianId: zed.id } });
  await db.request.update({ where: { id: mine[1] }, data: { technicianId: amy.id } });
});

afterAll(async () => {
  await saveSetting("portalRequestPage", before.page);
  await saveSetting("portal", before.portal);
  await cleanup();
  await db.$disconnect();
});

describe("the columns a requester is offered", () => {
  it("are the list's own, then the properties of the requester's request page", async () => {
    await saveSetting("portalRequestPage", { layout: null });
    const plain = await portalListColumns(alice.id);
    expect(plain.offered.map((c) => c.key)).toEqual(["requester", "technician", "status", "createdAt", "kind", "lastActivityAt", "template", "approvalStatus", "attachments"]);
    // As the list was before it had a chooser, and nobody has chosen yet.
    expect(plain.shown.map((c) => c.key)).toEqual(["requester", "technician", "status", "createdAt"]);
    expect(plain.chosen).toBe(false);

    await saveSetting("portalRequestPage", layout(["requestId", "status", "priority", "category", "dueBy", "cf.room"]));
    const more = await portalListColumns(alice.id);
    expect(more.extra).toEqual([
      { key: "priority", label: "Priority", default: false },
      { key: "category", label: "Category", default: false },
      { key: "dueBy", label: "Due by", default: false },
    ]);
    // Nothing the page keeps from requesters: no group, site or SLA; and no additional fields.
    for (const key of ["group", "site", "sla", "cf.room", "requestId"]) expect(more.offered.map((c) => c.key)).not.toContain(key);
  });

  it("are kept per person, in their order, and only while the page still shows them", async () => {
    await saveSetting("portalRequestPage", layout(["priority", "category"]));
    // "group" is not on the page: a hand-made form cannot add it.
    await savePortalListColumns(alice.id, ["priority", "status", "group", "technician", "nonsense"]);
    const hers = await portalListColumns(alice.id);
    expect(hers.shown.map((c) => c.key)).toEqual(["priority", "status", "technician"]);
    expect(hers.chosen).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: alice.id }, select: { listColumns: true } })).listColumns).toEqual({ [PORTAL_REQUEST_LIST]: ["priority", "status", "technician"] });
    const his = await portalListColumns(bob.id);
    expect(his.chosen).toBe(false);
    expect(his.shown.map((c) => c.key)).toEqual(["requester", "technician", "status", "createdAt"]);

    // The admin takes Priority off the requester's page: it leaves her list, and she cannot sort by it.
    await saveSetting("portalRequestPage", layout(["category"]));
    const after = await portalListColumns(alice.id);
    expect(after.shown.map((c) => c.key)).toEqual(["status", "technician"]);
    expect(portalSortOf(portalSortsFor(after.offered), "priority", "asc")).toEqual({ sort: null, dir: "desc" });
    expect(portalSortOf(portalSortsFor(after.offered), "category", "desc")).toEqual({ sort: "category", dir: "desc" });

    // Reset: the list as it was.
    await savePortalListColumns(alice.id, null);
    const reset = await portalListColumns(alice.id);
    expect(reset.chosen).toBe(false);
    expect(reset.shown.map((c) => c.key)).toEqual(["requester", "technician", "status", "createdAt"]);
  });

  it("have a sort only where the list can order by them", () => {
    const sorts = portalSortsFor([...portalLayoutColumns(["priority", "approvalStatus", "attachments"])]);
    expect(Object.keys(sorts)).toEqual(["id", "subject", "priority"]);
    expect(isColumnList(PORTAL_REQUEST_LIST)).toBe(true);
  });
});

describe("the sort in the address", () => {
  const sorts = portalSortsFor([{ key: "technician", label: "Technician", default: true }, { key: "createdAt", label: "Created", default: true }, { key: "lastActivityAt", label: "Last updated", default: false }]);

  it("is one of the list's sorts or nothing", () => {
    expect(portalSortOf(sorts, "technician", undefined)).toEqual({ sort: "technician", dir: "asc" });
    expect(portalSortOf(sorts, "createdAt", undefined)).toEqual({ sort: "createdAt", dir: "desc" });
    expect(portalSortOf(sorts, "createdAt", "asc")).toEqual({ sort: "createdAt", dir: "asc" });
    for (const raw of ["group", "description", "resolution", "requesterId", "__proto__", "toString", "", ["technician"], undefined]) expect(portalSortOf(sorts, raw, "asc").sort).toBeNull();
  });

  it("turns over on a second click of the same head, and reads Last updated when nothing is picked", () => {
    const none = { sort: null, dir: "desc" as const };
    expect(headWay("lastActivityAt", none)).toBe("desc");
    expect(headWay("technician", none)).toBeNull();
    expect(headSort("technician", none)).toEqual({ sort: "technician", dir: "asc" });
    expect(headSort("technician", { sort: "technician", dir: "asc" })).toEqual({ sort: "technician", dir: "desc" });
    expect(headSort("technician", { sort: "technician", dir: "desc" })).toEqual({ sort: "technician", dir: "asc" });
    // The list's own order is Last updated, newest first: its head turns that over.
    expect(headSort("lastActivityAt", none)).toEqual({ sort: "lastActivityAt", dir: "asc" });
    expect(headSort("createdAt", { sort: "technician", dir: "asc" })).toEqual({ sort: "createdAt", dir: "desc" });
  });

  it("rides along with the rows per page, both checked again when a form sends them back", () => {
    expect(portalListKeep(null, "desc", PORTAL_PAGE_SIZE)).toEqual({});
    expect(portalListKeep("subject", "asc", 50)).toEqual({ sort: "subject", dir: "asc", size: "50" });
    expect(portalListKeepOf("sort=subject&dir=asc&size=50")).toEqual({ sort: "subject", dir: "asc", size: "50" });
    expect(portalListKeepOf("sort=passwordHash&dir=sideways&size=5000&saved=x&tab=team")).toEqual({});
    expect(portalListKeepOf(null)).toEqual({});
    expect([...PORTAL_PAGE_SIZES]).toEqual([10, 20, 25, 50, 75, 100]);
    expect(pageSizeOf("20", PORTAL_PAGE_SIZE, PORTAL_PAGE_SIZES)).toBe(20);
    expect(pageSizeOf("100", PORTAL_PAGE_SIZE, PORTAL_PAGE_SIZES)).toBe(100);
    for (const raw of ["15", "1000", "-10", "all", undefined]) expect(pageSizeOf(raw, PORTAL_PAGE_SIZE, PORTAL_PAGE_SIZES)).toBe(20);
    // The console's lists keep their own choices.
    expect(pageSizeOf("20")).toBe(25);
  });
});

describe("a sorted page of the list", () => {
  const subjects = (rows: { subject: string }[]) => rows.map((r) => r.subject.slice(P.length));

  it("is in the list's own order without a sort: the last activity first", async () => {
    const { total, rows } = await list(ownTabWhere(alice.id, "open"), null, "desc");
    expect(total).toBe(5);
    const at = rows.map((r) => r.lastActivityAt.getTime());
    expect(at).toEqual([...at].sort((a, b) => b - a));
  });

  it("orders by a field, a name and the status in the portal's words, both ways", async () => {
    const own = ownTabWhere(alice.id, "open");
    expect(subjects((await list(own, "subject", "asc")).rows)).toEqual(["alpha", "bravo printer", "charlie", "delta printer", "echo"]);
    expect(subjects((await list(own, "subject", "desc")).rows)).toEqual(["echo", "delta printer", "charlie", "bravo printer", "alpha"]);
    const numbers = (await list(own, "id", "asc")).rows.map((r) => r.number);
    expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    // By the technician's name; the unassigned last whichever way.
    expect(subjects((await list(own, "technician", "asc")).rows).slice(0, 2)).toEqual(["alpha", "delta printer"]);
    expect(subjects((await list(own, "technician", "desc")).rows).slice(0, 2)).toEqual(["delta printer", "alpha"]);
    // By the status as the requester reads it ("Waiting" for every status that stops the clock).
    const waiting = await db.status.findFirst({ where: { stopTimer: true, statusType: "IN_PROGRESS" } });
    if (waiting) await db.request.update({ where: { id: mine[2] }, data: { statusId: waiting.id } });
    const labels = (await list(own, "status", "asc")).rows.map((r) => portalStatus(r.status));
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true })));
    const back = (await list(own, "status", "desc")).rows.map((r) => portalStatus(r.status));
    expect(back).toEqual([...labels].reverse().sort((a, b) => b.localeCompare(a, undefined, { sensitivity: "base", numeric: true })));
    if (waiting) expect(new Set(labels).size).toBeGreaterThan(1);
  });

  it("never holds a request from outside the view, whatever the sort", async () => {
    const own = ownTabWhere(alice.id, "open");
    const department = (await colleagueRequests(alice.id))!.where;
    expect(department).not.toBeNull();
    const view = (await portalViewState(alice.id, { cv: JSON.stringify({ match: "all", conditions: [{ field: "subject", operator: "contains", value: "printer" }] }) })).where!;
    const bounds = [
      { where: own, ids: mine },
      // The department view: her colleagues' requests, not her own, not another department's.
      { where: department, ids: bobs },
      // A custom view over everything she may read: hers and her department's that match.
      { where: view, ids: [mine[0], mine[3], bobs[0]] },
    ];
    for (const { where, ids } of bounds) {
      for (const sort of [null, ...(Object.keys(PORTAL_SORTS) as PortalSortKey[])]) {
        for (const dir of ["asc", "desc"] as const) {
          const { total, rows } = await list(where, sort, dir);
          expect({ sort, dir, ids: rows.map((r) => r.id).sort() }).toEqual({ sort, dir, ids: [...ids].sort() });
          expect(total).toBe(ids.length);
          for (const id of carols) expect(rows.map((r) => r.id)).not.toContain(id);
        }
      }
    }
  });

  it("pages by the chosen rows per page, a row on one page only", async () => {
    const own = ownTabWhere(alice.id, "open");
    for (const sort of ["subject", "technician", "status"] as const) {
      const whole = (await list(own, sort, "asc")).rows.map((r) => r.id);
      const pages = await Promise.all([1, 2, 3, 4].map((page) => list(own, sort, "asc", page, 2)));
      expect(pages.map((p) => p.rows.length)).toEqual([2, 2, 1, 0]);
      expect(pages.map((p) => p.total)).toEqual([5, 5, 5, 5]);
      expect(pages.flatMap((p) => p.rows.map((r) => r.id))).toEqual(whole);
    }
  });

  it("reads beside a row only what its shown columns need", async () => {
    const own = ownTabWhere(alice.id, "open");
    const plain = (await portalRequestRows({ where: own, sort: null, dir: "desc", page: 1, size: 5, columns: ["technician", "status"] })).rows[0] as unknown as Record<string, unknown>;
    for (const key of ["priority", "group", "site", "_count"]) expect(Object.hasOwn(plain, key)).toBe(false);
    const more = (await portalRequestRows({ where: own, sort: null, dir: "desc", page: 1, size: 5, columns: ["priority", "attachments"] })).rows[0];
    expect(Object.hasOwn(more, "priority")).toBe(true);
    expect(more._count?.attachments).toBe(0);
  });
});

describe("the list's density", () => {
  it("is each person's own, under the list's own key, with no refresh frequency", async () => {
    expect(isDensityList(PORTAL_REQUEST_LIST)).toBe(true);
    expect(isRefreshList(PORTAL_REQUEST_LIST)).toBe(false);
    expect(await listDensityFor(alice.id, PORTAL_REQUEST_LIST)).toBe("comfort");
    await saveListDensity(alice.id, PORTAL_REQUEST_LIST, "compact");
    expect(await listDensityFor(alice.id, PORTAL_REQUEST_LIST)).toBe("compact");
    // The console's request list and other people keep theirs.
    expect(await listDensityFor(alice.id, "requests")).toBe("comfort");
    expect(await listDensityFor(bob.id, PORTAL_REQUEST_LIST)).toBe("comfort");
    await saveListDensity(alice.id, PORTAL_REQUEST_LIST, "comfort");
    expect(await listDensityFor(alice.id, PORTAL_REQUEST_LIST)).toBe("comfort");
  });
});
