// Phase 406: the Helpdesk dashboard's open requests by category and request inflow, and the parts
// a donut folds into "Other". Each widget is rendered as Home renders it for a person, and every
// number in it is checked against the request list it opens, read as the list reads its address
// (parseListParams, then buildListWhere): the list must give the very number shown. A person with
// a narrower view of requests gets narrower numbers, and one with none gets no widget and no list.
// Everything here is at a site of the test's own, so the desk's other requests stay out of it.
import { isValidElement } from "react";
import Link from "next/link";
import { DateTime } from "luxon";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Bars, Columns, Tile } from "@/app/(console)/dashboard-charts";
import { FoldedParts } from "@/app/(console)/dashboard-fold";
import { widgetNodes } from "@/app/(console)/dashboard-nodes";
import type { CurrentUser } from "@/lib/auth/session";
import { drillRequests } from "@/lib/dashboards/drill";
import { CREATED_LAST_24_HOURS } from "@/lib/dashboards/inflow";
import type { ChartKind } from "@/lib/dashboards/look";
import { dashboardRange } from "@/lib/dashboards/range";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import type { Grant } from "@/lib/permissions";
import { listQuery } from "@/lib/requests/list-columns";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { effectiveTimeFilter } from "@/lib/requests/time-filter";
import { requestTimeFilterFor } from "@/lib/requests/time-filter-store";
import { appTimeZone } from "@/lib/time";

// The widgets' modules are server-only; the test calls them as the server does.
vi.mock("server-only", () => ({}));

const MARK = "@p406.int.test";
const P = "P406 int ";
// Every date on both sides is read from this moment: the last 24 hours move with the clock.
const now = new Date();
const zone = appTimeZone();
const today = DateTime.fromJSDate(now, { zone }).startOf("day");
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const atDay = (daysAgo: number, hour = 10) => today.minus({ days: daysAgo }).set({ hour }).toJSDate();
const cat = (i: number) => `${P}cat ${i}`;

type Person = CurrentUser;
let boss: Person;
let narrow: Person;
let nobody: Person;
let siteId = "";
let otherSiteId = "";
let groupId = "";
const categoryIds: string[] = [];

type Found = { href: string; value: number; label: string; folded: boolean };
type Walked = { found: Found[]; more: number[] };

/**
 * Renders the tree (server components are called as functions) and collects every number that is
 * a link: counters, bars and columns from their props, and links named "<name>: <count>" (a
 * donut's slices, a table's cells, the parts under "Other"). The button that opens the parts under
 * "Other" runs in the browser: it is not called, its count is noted and the list handed to it read.
 */
async function walk(node: unknown, out: Walked, folded = false): Promise<void> {
  if (node == null || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const n of node) await walk(n, out, folded);
    return;
  }
  if (node instanceof Promise) return walk(await node, out, folded);
  if (!isValidElement(node)) return;
  const type = node.type as unknown;
  const props = node.props as Record<string, unknown>;
  if (type === Tile) {
    out.found.push({ href: props.href as string, value: props.value as number, label: props.label as string, folded });
    return;
  }
  if (type === Bars || type === Columns) {
    const href = props.href as ((k: string) => string) | undefined;
    for (const r of props.rows as { key: string; label: string; value: number }[]) if (href) out.found.push({ href: href(r.key), value: r.value, label: r.label, folded });
    return;
  }
  if (type === FoldedParts) {
    out.more.push(props.count as number);
    return walk(props.children, out, true);
  }
  if (type === Link) {
    const m = /^(.*): (\d+)$/.exec(String(props["aria-label"] ?? ""));
    if (m) out.found.push({ href: props.href as string, value: Number(m[2]), label: m[1], folded });
    return;
  }
  if (typeof type === "function") return walk(await (type as (p: unknown) => unknown)(props), out, folded);
  return walk(props.children, out, folded);
}

type Filter = { siteId?: string; groupId?: string; chart?: ChartKind; period?: string };

/** One widget as Home draws it for the person, at the test's site unless told otherwise. */
async function render(u: Person, key: "inflow" | "by-category", f: Filter = {}): Promise<Walked> {
  const nodeOf = await widgetNodes(u, "helpdesk", { siteId: f.siteId ?? siteId, groupId: f.groupId ?? "", chart: f.chart, range: f.period ? dashboardRange({ period: f.period }, new Date(), zone) : undefined });
  const out: Walked = { found: [], more: [] };
  await walk(nodeOf(key), out);
  return out;
}

/** The list's own reading of an address for this person; null when they may not see requests. */
async function listWhere(href: string, u: Person, at = new Date()) {
  const url = new URL(href, "http://x");
  const p = parseListParams(Object.fromEntries(url.searchParams));
  const time = effectiveTimeFilter(p, p.range ? "all" : await requestTimeFilterFor(u.id));
  return buildListWhere(u, { ...p, ...time }, at, { firstWeekday: await firstWeekday() });
}

/** The total of the request list an address opens, as the list page counts it for this person. */
async function listTotal(href: string, u: Person, at = new Date()) {
  const where = await listWhere(href, u, at);
  return db.request.count({ where: where! });
}

/** The test's requests an address lists for this person, by the last word of their subject. */
async function listed(href: string, u: Person) {
  const where = await listWhere(href, u);
  const rows = await db.request.findMany({ where: where!, select: { subject: true } });
  return rows.map((r) => r.subject.slice(P.length)).sort();
}

/** Every number found opens the request list, pinned to All time, with the dashboard's site, and equals its total. */
async function expectParity(found: Found[], u: Person) {
  for (const f of found) {
    const url = new URL(f.href, "http://x");
    expect(url.pathname, f.label).toBe("/requests");
    expect(url.searchParams.get("range"), f.label).toBe("all");
    expect(url.searchParams.get("site"), f.label).toBe(siteId);
    expect(await listTotal(f.href, u), `${f.label} · ${f.href}`).toBe(f.value);
  }
}

const parts = (w: Walked, folded: boolean) => w.found.filter((f) => f.folded === folded).map((f) => `${f.label.replace(P, "")}: ${f.value}`);
const person = (id: string, key: string, grants: Grant[], groupIds: string[] = []): Person => ({ id, email: `${key}${MARK}`, name: `${P}${key}`, userType: "TECHNICIAN", siteId: null, grants, groupIds, siteIds: [] });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const userIds = users.map((x) => x.id);
  const reqs = await db.request.findMany({ where: { OR: [{ subject: { startsWith: P } }, { requesterId: { in: userIds } }] }, select: { id: true } });
  const reqIds = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqIds } }, { actorId: { in: userIds } }] } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: reqIds } }, { subject: { startsWith: P } }] } });
  await db.request.deleteMany({ where: { id: { in: reqIds } } });
  await db.notification.deleteMany({ where: { userId: { in: userIds } } });
  await db.category.deleteMany({ where: { name: { startsWith: P } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.site.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: userIds } } });
}

beforeAll(async () => {
  // Frozen for the whole file, so the widgets, the list and the fixtures share one clock.
  vi.useFakeTimers({ toFake: ["Date"], now });
  await cleanup();
  siteId = (await db.site.create({ data: { name: `${P}site` } })).id;
  otherSiteId = (await db.site.create({ data: { name: `${P}other site` } })).id;
  groupId = (await db.technicianGroup.create({ data: { name: `${P}group` } })).id;
  const ids: Record<string, string> = {};
  for (const key of ["boss", "narrow", "nobody"]) ids[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `${P}${key}`, userType: "TECHNICIAN" } })).id;
  boss = person(ids.boss, "boss", [{ module: "requests", action: "view", scope: "ALL" }]);
  // Sees the requests of their group (and their own, of which there are none here).
  narrow = person(ids.narrow, "narrow", [{ module: "requests", action: "view", scope: "GROUP" }], [groupId]);
  // A technician whose role gives no view of requests at all.
  nobody = person(ids.nobody, "nobody", []);

  // Ten categories, so a donut has more parts than colours; the last one was made inactive since.
  categoryIds.length = 0;
  for (let i = 0; i < 10; i++) categoryIds.push((await db.category.create({ data: { name: cat(i), isActive: i !== 9 } })).id);

  const [open, closed] = await Promise.all([db.status.findUniqueOrThrow({ where: { systemKey: "open" } }), db.status.findUniqueOrThrow({ where: { systemKey: "closed" } })]);
  type Row = { name: string; cat: number | null; createdAt: Date; group?: boolean; done?: boolean; archived?: boolean; elsewhere?: boolean };
  const rows: Row[] = [
    // Category 0: three open requests. "a" was raised 23 hours ago, "b" 25 hours ago.
    { name: "a", cat: 0, createdAt: hoursAgo(23), group: true },
    { name: "b", cat: 0, createdAt: hoursAgo(25) },
    { name: "c", cat: 0, createdAt: atDay(3) },
    // Category 1: "d" in the first minute of the 7 days, "e" an hour before they start.
    { name: "d", cat: 1, createdAt: atDay(6, 0), group: true },
    { name: "e", cat: 1, createdAt: atDay(7, 23) },
    // Category 2: "f" inside the 30 days, "g" before them.
    { name: "f", cat: 2, createdAt: atDay(20) },
    { name: "g", cat: 2, createdAt: atDay(31) },
    // No category.
    { name: "n1", cat: null, createdAt: hoursAgo(1) },
    { name: "n2", cat: null, createdAt: atDay(40) },
    // Categories 3 to 9: one old open request each.
    ...Array.from({ length: 7 }, (_, i): Row => ({ name: `k${i + 3}`, cat: i + 3, createdAt: atDay(45) })),
    // Completed two hours after it was raised: received, but not open.
    { name: "closed", cat: 0, createdAt: hoursAgo(2), done: true },
    // Archived: off the list, and so off the dashboard.
    { name: "archived", cat: 1, createdAt: hoursAgo(3), archived: true },
    // At another site.
    { name: "elsewhere", cat: 0, createdAt: hoursAgo(4), elsewhere: true },
  ];
  for (const r of rows) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({
      data: {
        number: Number(nextval),
        subject: `${P}${r.name}`,
        // Raised by and assigned to the boss: none is the narrow person's own, and none is unrouted.
        requesterId: boss.id,
        createdById: boss.id,
        technicianId: boss.id,
        statusId: r.done ? closed.id : open.id,
        siteId: r.elsewhere ? otherSiteId : siteId,
        groupId: r.group ? groupId : null,
        categoryId: r.cat === null ? null : categoryIds[r.cat],
        createdAt: r.createdAt,
        lastActivityAt: r.createdAt,
        ...(r.done ? { resolvedAt: now, closedAt: now } : {}),
        ...(r.archived ? { archivedAt: now } : {}),
      },
    });
  }
});

afterAll(async () => {
  await cleanup();
  vi.useRealTimers();
  await db.$disconnect();
});

describe("Phase 406: open requests by category", () => {
  it("counts the open requests of each category, the largest first, and each part opens the requests it counts", async () => {
    const w = await render(boss, "by-category");
    // Sixteen open requests in eleven parts: the seven largest have a slice (equal counts by name).
    expect(parts(w, false)).toEqual(["cat 0: 3", "Not set: 2", "cat 1: 2", "cat 2: 2", "cat 3: 1", "cat 4: 1", "cat 5: 1"]);
    await expectParity(w.found, boss);
    // The completed, the archived and the other site's request are in no part.
    expect(w.found.reduce((a, f) => a + f.value, 0)).toBe(16);
    // "Not set" opens the requests without a category.
    const notSet = w.found.find((f) => f.label === "Not set")!;
    expect(new URL(notSet.href, "http://x").searchParams.get("adv")).toContain("isEmpty");
    expect(await listed(notSet.href, boss)).toEqual(["n1", "n2"]);
    expect(await listed(w.found.find((f) => f.label === cat(0))!.href, boss)).toEqual(["a", "b", "c"]);
  });

  it("lists the parts a donut folds into Other, each with its count and its requests, adding up to the whole", async () => {
    const w = await render(boss, "by-category");
    // One button, naming how many parts are under Other.
    expect(w.more).toEqual([4]);
    // The inactive category keeps its name while a request still carries it.
    expect(parts(w, true)).toEqual(["cat 6: 1", "cat 7: 1", "cat 8: 1", "cat 9: 1"]);
    const folded = w.found.filter((f) => f.folded);
    await expectParity(folded, boss);
    expect(await listed(folded[3].href, boss)).toEqual(["k9"]);
    // No part under Other is larger than one with a slice of its own.
    const shown = w.found.filter((f) => !f.folded);
    expect(Math.max(...folded.map((f) => f.value))).toBeLessThanOrEqual(Math.min(...shown.map((f) => f.value)));
    // Every part is somewhere, once.
    expect(new Set(w.found.map((f) => f.href)).size).toBe(11);
  });

  it("opens the same requests drawn as bars, columns or a table, where no part is folded", async () => {
    const donut = await render(boss, "by-category");
    const all = donut.found.map((f) => `${f.href} | ${f.value}`).sort();
    for (const chart of ["bars", "columns", "table"] as const) {
      const w = await render(boss, "by-category", { chart });
      expect(w.more, chart).toEqual([]);
      expect(w.found.map((f) => `${f.href} | ${f.value}`).sort(), chart).toEqual(all);
    }
  });

  it("keeps the dashboard's group in its numbers and in its links", async () => {
    const inGroup = await render(boss, "by-category", { groupId });
    expect(parts(inGroup, false)).toEqual(["cat 0: 1", "cat 1: 1"]);
    expect(inGroup.more).toEqual([]);
    await expectParity(inGroup.found, boss);
    expect(new URL(inGroup.found[0].href, "http://x").searchParams.get("group")).toBe(groupId);
    const noGroup = await render(boss, "by-category", { groupId: "none" });
    expect(noGroup.found.reduce((a, f) => a + f.value, 0)).toBe(14);
    await expectParity(noGroup.found, boss);
  });

  it("shows nothing to count at a site without open requests", async () => {
    const empty = (await db.site.create({ data: { name: `${P}empty site` } })).id;
    const w = await render(boss, "by-category", { siteId: empty });
    expect(w.found).toEqual([]);
    expect(w.more).toEqual([]);
  });
});

describe("Phase 406: request inflow", () => {
  const values = (w: Walked) => w.found.map((f) => f.value);

  it("counts the requests received in the last 24 hours, 7 days and 30 days, whatever became of them", async () => {
    const w = await render(boss, "inflow");
    expect(w.found.map((f) => f.label)).toEqual(["Received in the last 24 hours", "Received in the last 7 days", "Received in the last 30 days"]);
    // 24 hours: a, n1 and the completed one. 7 days: also b, c and d. 30 days: also e and f.
    expect(values(w)).toEqual([3, 6, 8]);
    await expectParity(w.found, boss);
    for (const f of w.found) expect(new URL(f.href, "http://x").searchParams.get("view"), f.label).toBe("all");
  });

  it("opens exactly the requests it counts: 23 hours ago is in, 25 hours ago is not; day 6 is in, day 7 is not", async () => {
    const [day, week, month] = (await render(boss, "inflow")).found;
    expect(new URL(day.href, "http://x").searchParams.get("created")).toBe(CREATED_LAST_24_HOURS);
    expect(await listed(day.href, boss)).toEqual(["a", "closed", "n1"]);
    expect(new URL(week.href, "http://x").searchParams.get("created")).toBe(`${today.minus({ days: 6 }).toISODate()}..${today.toISODate()}`);
    expect(await listed(week.href, boss)).toEqual(["a", "b", "c", "closed", "d", "n1"]);
    expect(new URL(month.href, "http://x").searchParams.get("created")).toBe(`${today.minus({ days: 29 }).toISODate()}..${today.toISODate()}`);
    expect(await listed(month.href, boss)).toEqual(["a", "b", "c", "closed", "d", "e", "f", "n1"]);
  });

  it("does not move with the page's Period, and keeps the dashboard's group", async () => {
    expect(values(await render(boss, "inflow", { period: "90d" }))).toEqual([3, 6, 8]);
    const inGroup = await render(boss, "inflow", { groupId });
    expect(values(inGroup)).toEqual([1, 2, 2]);
    await expectParity(inGroup.found, boss);
  });

  it("reads the last 24 hours from the clock the list is handed, so a list opened later has moved on", async () => {
    const [day] = (await render(boss, "inflow")).found;
    // Two hours on, the request raised 23 hours ago has left the window.
    expect(await listTotal(day.href, boss, new Date(now.getTime() + 2 * 3_600_000))).toBe(2);
    // A day on, nothing of the test's is left in it.
    expect(await listTotal(day.href, boss, new Date(now.getTime() + 24 * 3_600_000))).toBe(0);
  });

  it("is kept by the list's own links, and read by the pop-up as by the list", async () => {
    const [day] = (await render(boss, "inflow")).found;
    const p = parseListParams(Object.fromEntries(new URL(day.href, "http://x").searchParams));
    expect(p.created).toBe(CREATED_LAST_24_HOURS);
    // Paging, sorting and a saved view go through the list's own address builder.
    const next = new URLSearchParams(listQuery(p, { page: 2 }).slice(1));
    expect([next.get("created"), next.get("view"), next.get("site"), next.get("page")]).toEqual([CREATED_LAST_24_HOURS, "all", siteId, "2"]);
    expect(listQuery(p, { created: "" })).not.toContain("created");
    const drill = await drillRequests(boss, day.href);
    expect(drill?.total).toBe(day.value);
    expect(drill?.rows.map((r) => r.subject.slice(P.length)).sort()).toEqual(["a", "closed", "n1"]);
  });
});

describe("Phase 406: only what the person may see", () => {
  it("gives a person with no view of requests no widget, no list and no pop-up", async () => {
    const nodeOf = await widgetNodes(nobody, "helpdesk", { siteId, groupId: "" });
    expect(nodeOf("inflow")).toBeNull();
    expect(nodeOf("by-category")).toBeNull();
    const [day] = (await render(boss, "inflow")).found;
    // The address another person's number opens is refused by the list for this one.
    expect(await listWhere(day.href, nobody)).toBeNull();
    expect(await drillRequests(nobody, day.href)).toBeNull();
    expect(buildListWhere(nobody, parseListParams({ created: CREATED_LAST_24_HOURS, view: "all" }))).toBeNull();
  });

  it("counts for a technician limited to their group only that group's requests, and names only its categories", async () => {
    const mine = await render(narrow, "by-category");
    // Requests "a" and "d" are in the group; no other category is named to this person.
    expect(parts(mine, false)).toEqual(["cat 0: 1", "cat 1: 1"]);
    expect(mine.more).toEqual([]);
    await expectParity(mine.found, narrow);
    const inflow = await render(narrow, "inflow");
    expect(inflow.found.map((f) => f.value)).toEqual([1, 2, 2]);
    await expectParity(inflow.found, narrow);
    expect(await listed(inflow.found[2].href, narrow)).toEqual(["a", "d"]);
  });

  it("opens no more through another person's link than the person's own list would", async () => {
    const theirs = await render(boss, "by-category");
    // Category 2 and the parts under Other hold none of the group's requests.
    const cat2 = theirs.found.find((f) => f.label === cat(2))!;
    expect(cat2.value).toBe(2);
    expect(await listTotal(cat2.href, narrow)).toBe(0);
    for (const f of theirs.found.filter((x) => x.folded)) expect(await listTotal(f.href, narrow), f.label).toBe(0);
    // The boss's 30 days hold eight requests; the same address shows this person their two.
    const month = (await render(boss, "inflow")).found[2];
    expect(await listTotal(month.href, narrow)).toBe(2);
    expect((await drillRequests(narrow, month.href))?.total).toBe(2);
  });
});
