// Phase 358: the portal's Dashboard tab. The figures are the signed-in person's own: the requests
// they are the requester of, outside the trash. Each tile's number is the total of the list it
// opens; statuses read as the portal words them; the due date and the category count only where
// requesters are shown them; months are cut in the reader's zone; the tab is a key of
// portal.navTabs that is off until ticked.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ownTabWhere } from "@/lib/portal";
import {
  DASHBOARD_FILTERS,
  dashboardFilterHref,
  dashboardFilterWhere,
  dashboardVisibility,
  loadPortalDashboard,
  monthBuckets,
  parseDashboardFilter,
  seesOtherRequests,
  spanInWords,
  statusParts,
  topWithOther,
  type DashboardFilter,
} from "@/lib/portal-dashboard";
import { parsePortalRequestPage } from "@/lib/portal-request-page";
import { getSetting, saveSetting, SETTINGS } from "@/lib/settings";

const MARK = "@p358.int.test";
const P = "INTP358 ";
const DAY = 86_400_000;
const HOUR = 3_600_000;
/** The moment the figures are read at: 20 November 2026, noon UTC. */
const NOW = new Date("2026-11-20T12:00:00.000Z");
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

let ana = "";
let ben = "";
let cara = "";
let dan = "";
const status: Record<string, string> = {};
const cat: Record<string, string> = {};
let layoutBefore: Awaited<ReturnType<typeof getSetting<"portalRequestPage">>>;

async function cleanup() {
  await db.request.deleteMany({ where: { subject: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  await db.category.deleteMany({ where: { name: { startsWith: P } } });
  await db.status.deleteMany({ where: { name: { startsWith: P } } });
}

type Row = {
  requester: string;
  by?: string;
  status: string;
  category?: string;
  created: Date;
  due?: Date;
  resolved?: Date;
  closed?: Date;
  trashed?: boolean;
};

async function raise(name: string, r: Row) {
  const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
  return db.request.create({
    data: {
      number: Number(nextval),
      subject: `${P}${name}`,
      requesterId: r.requester,
      createdById: r.by ?? r.requester,
      statusId: status[r.status],
      categoryId: r.category ? cat[r.category] : null,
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
  layoutBefore = await getSetting("portalRequestPage");
  for (const key of ["open", "on_hold", "resolved", "closed", "canceled"]) status[key] = (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
  // A second paused status (it reads "Waiting" too) and a completed one of the desk's own.
  status.parked = (await db.status.create({ data: { name: `${P}Parked`, statusType: "IN_PROGRESS", stopTimer: true, sortOrder: 900 } })).id;
  status.done = (await db.status.create({ data: { name: `${P}Done`, statusType: "COMPLETED", stopTimer: true, sortOrder: 901 } })).id;
  for (const c of ["A", "B", "C", "D", "E", "F", "G"]) cat[c] = (await db.category.create({ data: { name: `${P}Cat ${c}` } })).id;
  const person = (key: string) => db.user.create({ data: { email: `${key}${MARK}`, name: `P358 ${key}`, userType: "REQUESTER" } }).then((u) => u.id);
  [ana, ben, cara, dan] = [await person("ana"), await person("ben"), await person("cara"), await person("dan")];

  // Ana's open requests.
  await raise("1 open", { requester: ana, status: "open", category: "A", created: ago(1), due: new Date(NOW.getTime() + DAY) });
  await raise("2 open, late", { requester: ana, status: "open", category: "A", created: ago(2), due: new Date(NOW.getTime() - HOUR) });
  await raise("3 on hold, late", { requester: ana, status: "on_hold", category: "A", created: ago(40), due: ago(2) });
  await raise("4 parked", { requester: ana, status: "parked", category: "B", created: ago(70) });
  // 31 October in UTC, 1 November in India.
  await raise("5 month's edge", { requester: ana, status: "open", category: "B", created: new Date("2026-10-31T20:00:00.000Z") });
  // Her completed ones.
  await raise("6 to confirm", { requester: ana, status: "resolved", category: "C", created: ago(10), resolved: ago(1) });
  await raise("7 closed", { requester: ana, status: "closed", category: "C", created: ago(12), resolved: ago(10), closed: ago(5) });
  await raise("8 closed earlier", { requester: ana, status: "closed", category: "D", created: ago(50), resolved: ago(46), closed: ago(45) });
  await raise("9 done", { requester: ana, status: "done", category: "E", created: ago(8), resolved: ago(7) });
  await raise("10 cancelled", { requester: ana, status: "canceled", category: "F", created: ago(3), resolved: ago(2), closed: ago(2) });
  await raise("11 closed long ago", { requester: ana, status: "closed", category: "G", created: ago(200), resolved: ago(150), closed: ago(150) });
  await raise("12 closed, no category", { requester: ana, status: "closed", created: ago(100), resolved: ago(95), closed: ago(95) });
  // Not hers to count: in the trash, raised by her for Ben, and Ben's own (shared with Cara).
  await raise("13 trashed", { requester: ana, status: "open", category: "A", created: ago(1), due: ago(1), trashed: true });
  await raise("14 for Ben", { requester: ben, by: ana, status: "open", category: "A", created: ago(1), due: ago(1) });
  const bens = await raise("15 Ben's", { requester: ben, status: "open", created: ago(1) });
  await db.requestShare.create({ data: { requestId: bens.id, userId: cara } });
});

afterAll(async () => {
  await saveSetting("portalRequestPage", layoutBefore);
  await cleanup();
  await db.$disconnect();
});

const load = (userId: string, more: Partial<{ zone: string; due: boolean; category: boolean }> = {}) => loadPortalDashboard(userId, { now: NOW, zone: "UTC", due: true, category: true, ...more });
const short = (rows: { label: string; value: number }[]) => rows.map((r) => [r.label.startsWith(P) ? r.label.slice(P.length) : r.label, r.value]);

describe("the dashboard's counts", () => {
  it("counts the requests the person is the requester of, outside the trash", async () => {
    const d = await load(ana);
    expect(d.total).toBe(12);
    expect(d.open).toBe(5);
    expect(d.waiting).toBe(1);
    expect(d.overdue).toBe(2);
    expect(d.closed30).toBe(3);
  });

  it("leaves out what the person raised for someone else: that counts for its requester", async () => {
    const d = await load(ben);
    expect([d.total, d.open, d.overdue]).toEqual([2, 2, 1]);
  });

  it("gives each tile the total of the list it opens", async () => {
    const d = await load(ana);
    const tile: Record<DashboardFilter, number> = { mine: d.open, waiting: d.waiting, overdue: d.overdue!, closed30: d.closed30 };
    for (const f of Object.keys(DASHBOARD_FILTERS) as DashboardFilter[]) {
      // As the requests list builds it: the tab's own requests, narrowed by the tile's filter.
      const listed = await db.request.count({ where: { AND: [ownTabWhere(ana, DASHBOARD_FILTERS[f].tab), dashboardFilterWhere(f, ana, NOW)] } });
      expect([f, listed]).toEqual([f, tile[f]]);
      expect(dashboardFilterHref(f)).toBe(`/portal/requests?tab=${DASHBOARD_FILTERS[f].tab}&filter=${f}`);
    }
    // The list's own "My open requests" is wider: it holds the request Ana raised for Ben too.
    expect(await db.request.count({ where: ownTabWhere(ana, "open") })).toBe(6);
  });

  it("is all zeros for someone with no requests", async () => {
    const d = await load(dan);
    expect(d).toMatchObject({ total: 0, open: 0, waiting: 0, overdue: 0, closed30: 0, statuses: [], categories: [], resolve: null });
    expect(d.months.map((m) => m.value)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("reads a filter from an address only when it is one", () => {
    expect(parseDashboardFilter("overdue")).toBe("overdue");
    expect(parseDashboardFilter("closed30")).toBe("closed30");
    expect(parseDashboardFilter("pending")).toBeNull();
    expect(parseDashboardFilter("toString")).toBeNull();
    expect(parseDashboardFilter(["mine"])).toBeNull();
  });
});

describe("what requesters are shown", () => {
  it("counts overdue requests and categories only where the requester layout has the property", async () => {
    const d = await load(ana, { due: false, category: false });
    expect(d.overdue).toBeNull();
    expect(d.categories).toBeNull();
    // The rest is unchanged.
    expect([d.total, d.open, d.closed30]).toEqual([12, 5, 3]);
  });

  it("reads the due date and the category off the requester layout", async () => {
    await saveSetting("portalRequestPage", { layout: parsePortalRequestPage({ properties: ["status", "technician"], cards: ["properties"], requesterCard: false })! });
    expect(await dashboardVisibility()).toEqual({ due: false, category: false });
    await saveSetting("portalRequestPage", { layout: parsePortalRequestPage({ properties: ["status", "dueBy", "category"], cards: ["properties"], requesterCard: false })! });
    expect(await dashboardVisibility()).toEqual({ due: true, category: true });
  });

  it("words statuses as the portal does, paused ones as one Waiting part", async () => {
    const d = await load(ana);
    expect(Object.fromEntries(short(d.statuses))).toEqual({ Open: 3, Waiting: 2, "Resolved: please confirm": 1, Closed: 4, Done: 1, Canceled: 1 });
    // Open statuses come first.
    expect(d.statuses.map((s) => s.open)).toEqual([true, true, false, false, false, false]);
    expect(d.statuses.every((s) => /^#[0-9a-f]{6}$/i.test(s.color))).toBe(true);
    expect(d.statuses.reduce((n, s) => n + s.value, 0)).toBe(d.total);
  });

  it("merges statuses by their wording, and gives a part without a colour one", () => {
    const base = { systemKey: null, statusType: "IN_PROGRESS", stopTimer: false, color: null };
    const parts = statusParts(
      [
        { statusId: "hold", count: 2 },
        { statusId: "vendor", count: 3 },
        { statusId: "new", count: 1 },
        { statusId: "gone", count: 9 },
        { statusId: "fixed", count: 4 },
      ],
      [
        { ...base, id: "new", name: "New", sortOrder: 5 },
        { ...base, id: "hold", name: "On Hold", stopTimer: true, sortOrder: 2, color: "#d97706" },
        { ...base, id: "vendor", name: "With the vendor", stopTimer: true, sortOrder: 1 },
        { ...base, id: "fixed", name: "Resolved", systemKey: "resolved", statusType: "COMPLETED", stopTimer: true, sortOrder: 0 },
      ],
    );
    expect(parts.map((p) => [p.label, p.value, p.open])).toEqual([
      ["Waiting", 5, true],
      ["New", 1, true],
      ["Resolved: please confirm", 4, false],
    ]);
    expect(parts[0].color).toBe("#d97706");
    expect(parts[1].color).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("the charts' numbers", () => {
  it("counts the last six months in the reader's zone", async () => {
    const utc = await load(ana);
    expect(utc.months.map((m) => [m.key, m.value])).toEqual([
      ["2026-06", 0],
      ["2026-07", 0],
      ["2026-08", 1],
      ["2026-09", 1],
      ["2026-10", 3],
      ["2026-11", 6],
    ]);
    expect(utc.months.map((m) => m.label)).toEqual(["Jun", "Jul", "Aug", "Sep", "Oct", "Nov"]);
    expect(utc.months[5].long).toBe("November 2026");
    // The request raised at 20:00 UTC on 31 October belongs to November in India.
    const india = await load(ana, { zone: "Asia/Kolkata" });
    expect(india.months.slice(4).map((m) => m.value)).toEqual([2, 7]);
  });

  it("cuts months at their first day in the zone", () => {
    const b = monthBuckets(new Date("2027-01-01T02:00:00.000Z"), "America/New_York", 3);
    // Still 31 December there.
    expect(b.map((m) => m.key)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(b[2].start.toISOString()).toBe("2026-12-01T05:00:00.000Z");
  });

  it("names the top five categories, the rest as Other, and requests without one last", async () => {
    const d = await load(ana);
    expect(short(d.categories!)).toEqual([
      ["Cat A", 3],
      ["Cat B", 2],
      ["Cat C", 2],
      ["Cat D", 1],
      ["Cat E", 1],
      ["Other", 2],
      ["No category", 1],
    ]);
    expect(d.categories!.reduce((n, c) => n + c.value, 0)).toBe(d.total);
  });

  it("adds up what is beyond the top few", () => {
    const rows = [
      { label: "b", value: 2 },
      { label: "a", value: 2 },
      { label: "c", value: 5 },
      { label: "d", value: 0 },
      { label: "e", value: 1 },
    ];
    expect(topWithOther(rows, 2)).toEqual([
      { label: "c", value: 5 },
      { label: "a", value: 2 },
      { label: "Other", value: 3 },
    ]);
    // Nothing beyond the top: no "Other".
    expect(topWithOther(rows, 4).map((r) => r.label)).toEqual(["c", "a", "b", "e"]);
  });

  it("averages raised-to-resolved over the requests closed in the last 90 days", async () => {
    const d = await load(ana);
    // Two days, four days and one day; the cancelled one, the one to confirm and older ones are out.
    expect(d.resolve!.requests).toBe(3);
    expect(Math.round(d.resolve!.minutes)).toBe(Math.round(((2 + 4 + 1) / 3) * 1440));
    expect(spanInWords(d.resolve!.minutes)).toBe("2 days 8 hours");
    expect((await load(ben)).resolve).toBeNull();
  });

  it("says a length of time in words", () => {
    expect(spanInWords(0.2)).toBe("Less than a minute");
    expect(spanInWords(1)).toBe("1 minute");
    expect(spanInWords(59)).toBe("59 minutes");
    expect(spanInWords(60)).toBe("1 hour");
    expect(spanInWords(135)).toBe("2 hours 15 minutes");
    expect(spanInWords(1440)).toBe("1 day");
    expect(spanInWords(1440 * 3 + 61)).toBe("3 days 1 hour");
  });
});

describe("the page's line about other requests", () => {
  it("shows to people who can see requests this page leaves out", async () => {
    // Ana raised one for Ben; one of Ben's is shared with Cara.
    expect(await seesOtherRequests(ana, false)).toBe(true);
    expect(await seesOtherRequests(cara, false)).toBe(true);
    expect(await seesOtherRequests(ben, false)).toBe(false);
    expect(await seesOtherRequests(dan, false)).toBe(false);
    // A wider view scope (their colleagues' or their team's requests) is enough.
    expect(await seesOtherRequests(dan, true)).toBe(true);
  });
});

describe("the Dashboard tab's setting", () => {
  it("is a key of portal.navTabs that is off until ticked", () => {
    expect(SETTINGS.portal.parse({}).navTabs).toEqual(["catalog", "requests", "assets", "solutions", "announcements", "reminders", "approvals"]);
    // A list saved before the tab existed has no such key: the tab is off.
    expect(SETTINGS.portal.parse({ navTabs: ["requests", "catalog"] }).navTabs).not.toContain("dashboard");
    expect(SETTINGS.portal.parse({ navTabs: ["dashboard", "requests"] }).navTabs).toEqual(["dashboard", "requests"]);
    // As the Setup form sends it: an empty value and the ticked ones.
    expect(SETTINGS.portal.parse({ navTabs: ["", "dashboard"] }).navTabs).toEqual(["dashboard"]);
    expect(SETTINGS.portal.safeParse({ navTabs: ["dashboards"] }).success).toBe(false);
  });
});
