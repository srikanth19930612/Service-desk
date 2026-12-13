// Phase 376: the portal dashboard's executive views. Someone who may read their department's,
// their department's at their site, their site's or their team's requests gets the same figures for
// those. Each view counts exactly the requests of the list tab of the same name (own requests and
// the trash left out as there), and the figures counted in SQL (per month, time to resolve) agree
// with the same requests counted by query.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { colleagueRequests, reporteeOnlyWhere } from "@/lib/portal";
import { loadPortalDashboard, monthBuckets, ownScope, RESOLVE_DAYS, widerScopes, type DashboardScope } from "@/lib/portal-dashboard";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p376.int.test";
const P = "INTP376 ";
const DAY = 86_400_000;
const NOW = new Date("2026-12-10T12:00:00.000Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

const u: Record<string, string> = {};
const status: Record<string, string> = {};
let dept = "";
let otherDept = "";
let s1 = "";
let s2 = "";
let portalBefore: Awaited<ReturnType<typeof getSetting<"portal">>>;

async function cleanup() {
  await db.request.deleteMany({ where: { subject: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.department.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
}

async function raise(name: string, r: { requester: string; by?: string | null; status: string; created: Date; dept?: string | null; site?: string | null; due?: Date; resolved?: Date; closed?: Date; trashed?: boolean }) {
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  await db.request.create({
    data: {
      number: Number(nextval),
      subject: `${P}${name}`,
      requesterId: r.requester,
      createdById: r.by === undefined ? r.requester : r.by,
      statusId: status[r.status],
      departmentId: r.dept === undefined ? dept : r.dept,
      siteId: r.site === undefined ? s1 : r.site,
      createdAt: r.created,
      resolutionDueAt: r.due ?? null,
      resolvedAt: r.resolved ?? null,
      closedAt: r.closed ?? null,
      isDeleted: r.trashed ?? false,
    },
  });
}

beforeAll(async () => {
  await cleanup();
  portalBefore = await getSetting("portal");
  await saveSetting("portal", { ...portalBefore, showDepartmentRequests: false });
  for (const key of ["open", "resolved", "closed", "canceled"]) status[key] = (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
  s1 = (await db.site.create({ data: { name: `${P}Site 1` } })).id;
  s2 = (await db.site.create({ data: { name: `${P}Site 2` } })).id;
  dept = (await db.department.create({ data: { name: `${P}Finance` } })).id;
  otherDept = (await db.department.create({ data: { name: `${P}Sales` } })).id;
  const person = async (key: string, data: Partial<Prisma.UserUncheckedCreateInput> = {}) =>
    (u[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P376 ${key}`, userType: "REQUESTER", ...data } })).id);
  await person("boss", { departmentId: dept, siteId: s1, requestViewScope: "department" });
  await person("ann", { departmentId: dept, siteId: s1 });
  await person("bob", { departmentId: dept, siteId: s2 });
  await person("local", { departmentId: dept, siteId: s1, requestViewScope: "department_site" });
  await person("sitey", { siteId: s1, requestViewScope: "site" });
  await person("plain", { departmentId: dept, siteId: s1, requestViewScope: "own" });
  await person("switchy", { departmentId: dept, siteId: s1 });
  await person("mgr", { seesReporteeRequests: true });
  await db.user.updateMany({ where: { id: { in: [u.ann, u.bob] } }, data: { reportingToId: u.mgr } });

  await raise("ann open, late", { requester: u.ann, status: "open", created: ago(1), due: ago(0.5) });
  await raise("ann resolved", { requester: u.ann, status: "resolved", created: ago(9), resolved: ago(2) });
  await raise("bob closed at site 2", { requester: u.bob, status: "closed", site: s2, created: ago(20), resolved: ago(10), closed: ago(5) });
  // No one is recorded as having raised it: NULL handling must agree between the query and SQL.
  await raise("bob open, raised by no one", { requester: u.bob, by: null, status: "open", site: s2, created: ago(40) });
  await raise("bob cancelled", { requester: u.bob, status: "canceled", site: s2, created: ago(70), resolved: ago(65), closed: ago(65) });
  await raise("boss's own", { requester: u.boss, status: "open", created: ago(3) });
  await raise("raised by boss for ann", { requester: u.ann, by: u.boss, status: "closed", created: ago(15), resolved: ago(12), closed: ago(12) });
  await raise("ann trashed", { requester: u.ann, status: "open", created: ago(2), trashed: true });
  await raise("sales at site 1", { requester: u.plain, status: "open", dept: otherDept, created: ago(4) });
  await raise("old, before the months", { requester: u.ann, status: "closed", created: ago(400), resolved: ago(390), closed: ago(390) });
});

afterAll(async () => {
  await saveSetting("portal", portalBefore);
  await cleanup();
  await db.$disconnect();
});

const load = (scope: DashboardScope) => loadPortalDashboard(scope, { now: NOW, zone: "UTC", due: true, category: false });
const COMPLETED_NOT_RESOLVED: Prisma.RequestWhereInput = { status: { statusType: "COMPLETED", OR: [{ systemKey: null }, { systemKey: { notIn: ["resolved", "canceled"] } }] } };

/** Every figure of a view against the same requests counted by query. */
async function parity(scope: DashboardScope) {
  const d = await load(scope);
  const monthsFrom = monthBuckets(NOW, "UTC")[0].start;
  const resolveFrom = new Date(NOW.getTime() - RESOLVE_DAYS * DAY);
  const [total, months, resolved] = await Promise.all([
    db.request.count({ where: scope.where }),
    db.request.count({ where: { AND: [scope.where, { createdAt: { gte: monthsFrom } }] } }),
    db.request.count({ where: { AND: [scope.where, COMPLETED_NOT_RESOLVED, { OR: [{ closedAt: { gte: resolveFrom } }, { closedAt: null, resolvedAt: { gte: resolveFrom } }] }] } }),
  ]);
  expect(d.total, `${scope.view} total`).toBe(total);
  expect(d.months.reduce((n, m) => n + m.value, 0), `${scope.view} months`).toBe(months);
  expect(d.resolve?.requests ?? 0, `${scope.view} resolved`).toBe(resolved);
  return d;
}

describe("Phase 376: the portal dashboard's executive views", () => {
  it("offers each person the views their portal list has, and none to someone who sees only their own", async () => {
    const views = async (key: string) => (await widerScopes(u[key])).map((s) => [s.view, s.label, s.tab]);
    expect(await views("boss")).toEqual([["department", "My department's requests", "department"]]);
    expect(await views("local")).toEqual([["department", "My department's requests at my site", "department"]]);
    expect(await views("sitey")).toEqual([["site", "My site's requests", "site"]]);
    expect(await views("mgr")).toEqual([["team", "My team's requests", "team"]]);
    expect(await views("plain")).toEqual([]);
    // Without a setting of their own, the portal switch decides.
    expect(await views("switchy")).toEqual([]);
    await saveSetting("portal", { ...portalBefore, showDepartmentRequests: true });
    try {
      expect(await views("switchy")).toEqual([["department", "My department's requests", "department"]]);
    } finally {
      await saveSetting("portal", { ...portalBefore, showDepartmentRequests: false });
    }
  });

  it("counts the list tab's requests: own and trashed ones left out, as there", async () => {
    const [boss] = await widerScopes(u.boss);
    // The where is the list tab's own.
    expect(boss.where).toEqual((await colleagueRequests(u.boss))!.where);
    const d = await parity(boss);
    // Ann's three (the old one too) and Bob's closed and cancelled ones; not the boss's own, not the
    // one he raised for Ann, not the trash, not Sales. Nor Bob's open one with no one recorded as
    // having raised it: the list tab's "not raised by me" reads an unknown raiser as unknown, and
    // leaves it out (as the list does; reported as a follow-up).
    expect(d.total).toBe(5);
    expect(d.open).toBe(1);
    expect(d.waiting).toBe(1);
    expect(d.overdue).toBe(1);
    expect(d.closed30).toBe(1);
    expect(d.resolve?.requests).toBe(1);
  });

  it("narrows to the department at the site, or widens to the site", async () => {
    const [local] = await widerScopes(u.local);
    const dl = await parity(local);
    // At site 1: Ann's three, the boss's own and the one he raised for Ann (none is Local's own).
    expect(dl.total).toBe(5);
    const [site] = await widerScopes(u.sitey);
    const ds = await parity(site);
    // Site 1, any department: the five above, and Sales.
    expect(ds.total).toBe(6);
  });

  it("counts the team's requests: those whose requester reports to the person", async () => {
    const [team] = await widerScopes(u.mgr);
    expect(team.where).toEqual(await reporteeOnlyWhere(u.mgr));
    const d = await parity(team);
    // Ann's three (with the one raised for her) and Bob's three, the old one included in all.
    expect(d.total).toBe(7);
    expect(d.months.reduce((n, m) => n + m.value, 0)).toBe(6);
  });

  it("keeps the person's own view as it was", async () => {
    const d = await parity(ownScope(u.ann));
    expect(d.total).toBe(4);
    expect((await loadPortalDashboard(u.ann, { now: NOW, zone: "UTC", due: true, category: false })).total).toBe(4);
  });
});
