// Phase 358: the portal's Dashboard tab. One person's own figures, read-only: counts that open the
// requests list filtered the same way, and three charts with a figure for the time to resolve.
// "Own" is narrower here than on the requests list: the requests the person is the requester of,
// outside the trash. Requests they raised for someone else, their colleagues', their team's and
// the ones shared with them stay out. Every count comes from a grouped or counting query; no
// request rows are read.
// Phase 376: the executive views. A person who may read their department's, their site's or their
// team's requests in the portal also gets the same figures for those, each its own view, counting
// exactly the requests of the list tab of the same name.
import { DateTime } from "luxon";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { colleagueRequests, reporteeOnlyWhere } from "@/lib/portal";
import { WIDER_VIEW, type ColleagueTab, type ScopeArea } from "@/lib/portal-view-scope";
import { portalStatus, type StatusWording } from "@/lib/portal-history";
import { portalRequestPageOf } from "@/lib/portal-request-page";
import { getSetting } from "@/lib/settings";

const DAY = 86_400_000;
/** "Closed in the last 30 days", and the window the time to resolve is averaged over. */
export const CLOSED_DAYS = 30;
export const RESOLVE_DAYS = 90;
/** Months on the "raised per month" chart, this month included. */
export const MONTHS = 6;
/** Categories named on the chart; the rest are one "Other" bar. */
export const TOP_CATEGORIES = 5;

/** The requests a dashboard counts: the person is their requester, and they are not in the trash. */
export function dashboardRequestWhere(userId: string): Prisma.RequestWhereInput {
  return { requesterId: userId, isDeleted: false };
}

/** The dashboard's views: the person's own, and the wider ones the portal list also has. */
export type DashboardView = "mine" | ColleagueTab | "team";

/**
 * The requests one view counts, said twice: as a query condition, and as the same condition in SQL
 * for the two figures counted in SQL (per month, time to resolve; the request is `r`). `tab` is the
 * requests list tab that shows exactly these requests.
 */
export type DashboardScope = { view: DashboardView; label: string; tab: string; where: Prisma.RequestWhereInput; sql: Prisma.Sql };

/** The columns a scope may compare, as the SQL names them. */
const AREA_COLUMN: Record<keyof ScopeArea, Prisma.Sql> = { departmentId: Prisma.sql`r."departmentId"`, siteId: Prisma.sql`r."siteId"`, customerId: Prisma.sql`r."customerId"` };

/** A scope's area as SQL. An area that compares nothing would count the whole desk, so it is refused. */
export function areaSql(area: ScopeArea): Prisma.Sql {
  const parts = (Object.keys(AREA_COLUMN) as (keyof ScopeArea)[]).flatMap((k) => (area[k] ? [Prisma.sql`${AREA_COLUMN[k]} = ${area[k]}`] : area[k] === null ? [Prisma.sql`${AREA_COLUMN[k]} IS NULL`] : []));
  if (!area.departmentId && !area.siteId && !area.customerId) throw new Error("A colleagues' view needs a department, a site or a customer.");
  return Prisma.join(parts, " AND ");
}

/** The person's own requests (Phase 358). */
export function ownScope(userId: string): DashboardScope {
  return { view: "mine", label: "My dashboard", tab: "open", where: dashboardRequestWhere(userId), sql: Prisma.sql`r."requesterId" = ${userId} AND NOT r."isDeleted"` };
}

/**
 * The wider views the person has, in the order of the list's tabs: their colleagues' requests
 * (department, department at site, site, or customer, by their scope) and their team's. Each is the where of
 * the list tab of the same name; the SQL says the same thing, own requests left out as there.
 */
export async function widerScopes(userId: string): Promise<DashboardScope[]> {
  const [colleagues, team] = await Promise.all([colleagueRequests(userId), reporteeOnlyWhere(userId)]);
  const out: DashboardScope[] = [];
  if (colleagues) {
    const view = WIDER_VIEW[colleagues.scope];
    out.push({
      view: view.tab,
      label: view.label,
      tab: view.tab,
      where: colleagues.where,
      sql: Prisma.sql`NOT r."isDeleted" AND ${areaSql(colleagues.area)} AND NOT (r."requesterId" = ${userId} OR r."createdById" = ${userId})`,
    });
  }
  if (team) {
    const ids = (team.requesterId as { in: string[] }).in;
    out.push({ view: "team", label: "My team's requests", tab: "team", where: team, sql: Prisma.sql`NOT r."isDeleted" AND r."requesterId" IN (${Prisma.join(ids)})` });
  }
  return out;
}

/** Completed and not waiting for the requester to confirm (the home summary's "Completed"). */
const CLOSED_STATUS: Prisma.StatusWhereInput = { statusType: "COMPLETED", OR: [{ systemKey: null }, { systemKey: { not: "resolved" } }] };

/** When a request was completed: the day it was closed or cancelled, else the day it was resolved. */
function completedSince(since: Date): Prisma.RequestWhereInput {
  return { OR: [{ closedAt: { gte: since } }, { closedAt: null, resolvedAt: { gte: since } }] };
}

/**
 * The dashboard's tiles that open the requests list. Each narrows one tab of that list, and the
 * list takes the same filter from its address, so a tile's number is its list's total.
 */
export const DASHBOARD_FILTERS = {
  mine: { tab: "open", label: "Raised for me" },
  waiting: { tab: "closed", label: "Waiting on me" },
  overdue: { tab: "open", label: "Overdue" },
  closed30: { tab: "closed", label: `Closed in the last ${CLOSED_DAYS} days` },
} satisfies Record<string, { tab: "open" | "closed"; label: string }>;

export type DashboardFilter = keyof typeof DASHBOARD_FILTERS;

/** A dashboard filter from a query string value, or null when it is not one. */
export function parseDashboardFilter(v: unknown): DashboardFilter | null {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(DASHBOARD_FILTERS, v) ? (v as DashboardFilter) : null;
}

/** The requests behind one tile, whole: the tile counts them and the list shows them. */
export function dashboardFilterWhere(filter: DashboardFilter, userId: string, now: Date): Prisma.RequestWhereInput {
  return scopeFilterWhere(filter, dashboardRequestWhere(userId), now);
}

/** A tile's requests within any view's requests (Phase 376: the executive views count the same way). */
export function scopeFilterWhere(filter: DashboardFilter, mine: Prisma.RequestWhereInput, now: Date): Prisma.RequestWhereInput {
  switch (filter) {
    case "mine":
      return { AND: [mine, { status: { statusType: "IN_PROGRESS" } }] };
    // The desk delivered a fix and waits for the requester's word: "Resolved: please confirm".
    case "waiting":
      return { AND: [mine, { status: { systemKey: "resolved", statusType: "COMPLETED" } }] };
    // Past the "Due by" date the requester's page shows. Nothing of the SLA's own state is read.
    case "overdue":
      return { AND: [mine, { status: { statusType: "IN_PROGRESS" }, resolutionDueAt: { lt: now } }] };
    case "closed30":
      return { AND: [mine, { status: CLOSED_STATUS }, completedSince(new Date(now.getTime() - CLOSED_DAYS * DAY))] };
  }
}

/** The address of a tile's list. */
export function dashboardFilterHref(filter: DashboardFilter) {
  return `/portal/requests?tab=${DASHBOARD_FILTERS[filter].tab}&filter=${filter}`;
}

/**
 * What the requester layout (Setup › Requester request page) lets requesters see of a request, as
 * far as the dashboard needs it: the due date, and the category. Figures built on a property the
 * layout leaves out are left out too.
 */
export async function dashboardVisibility(): Promise<{ due: boolean; category: boolean }> {
  const properties = portalRequestPageOf((await getSetting("portalRequestPage")).layout).properties as string[];
  return { due: properties.includes("dueBy"), category: properties.includes("category") };
}

export type MonthBucket = { key: string; label: string; long: string; start: Date };

/** The last `months` calendar months in `zone`, oldest first, this month last. */
export function monthBuckets(now: Date, zone: string, months = MONTHS): MonthBucket[] {
  const first = DateTime.fromJSDate(now, { zone }).startOf("month");
  return Array.from({ length: months }, (_, i) => {
    const m = first.minus({ months: months - 1 - i });
    return { key: m.toFormat("yyyy-MM"), label: m.toFormat("LLL"), long: m.toFormat("LLLL yyyy"), start: m.toJSDate() };
  });
}

/** The largest `top` rows by value (a tie by name), and the rest added up as "Other". */
export function topWithOther(rows: { label: string; value: number }[], top = TOP_CATEGORIES, other = "Other"): { label: string; value: number }[] {
  const sorted = rows.filter((r) => r.value > 0).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
  const rest = sorted.slice(top).reduce((s, r) => s + r.value, 0);
  return rest ? [...sorted.slice(0, top), { label: other, value: rest }] : sorted;
}

type StatusRow = StatusWording & { id: string; color: string | null; sortOrder: number };
export type StatusPart = { label: string; value: number; color: string; open: boolean };

/** One colour per part when a status has none of its own. */
const FALLBACK_COLOURS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];

/**
 * Counts per status in the portal's wording: statuses that read the same to a requester (every
 * paused one is "Waiting") are one part. Open statuses first, each group in the statuses' own order.
 */
export function statusParts(counts: { statusId: string; count: number }[], statuses: StatusRow[]): StatusPart[] {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const parts = new Map<string, StatusPart & { order: number }>();
  for (const c of counts) {
    const s = byId.get(c.statusId);
    if (!s || c.count <= 0) continue;
    const label = portalStatus(s);
    const open = s.statusType !== "COMPLETED";
    const order = (open ? 0 : 1_000_000) + s.sortOrder;
    const part = parts.get(label);
    if (part) {
      part.value += c.count;
      if (order < part.order) Object.assign(part, { order, open, color: s.color ?? part.color });
    } else parts.set(label, { label, value: c.count, color: s.color ?? "", open, order });
  }
  return [...parts.values()]
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label))
    .map(({ label, value, color, open }, i) => ({ label, value, color: color || FALLBACK_COLOURS[i % FALLBACK_COLOURS.length], open }));
}

/** A length of time in words, to two units: "3 days 4 hours", "5 hours 10 minutes", "12 minutes". */
export function spanInWords(minutes: number) {
  const total = Math.max(0, Math.round(minutes));
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const d = Math.floor(total / 1440);
  const h = Math.floor((total % 1440) / 60);
  const m = total % 60;
  if (d) return h ? `${unit(d, "day")} ${unit(h, "hour")}` : unit(d, "day");
  if (h) return m ? `${unit(h, "hour")} ${unit(m, "minute")}` : unit(h, "hour");
  return total < 1 ? "Less than a minute" : unit(m, "minute");
}

export type PortalDashboard = {
  /** All the person's requests, open and closed. */
  total: number;
  open: number;
  waiting: number;
  /** Null when requesters are not shown a due date. */
  overdue: number | null;
  closed30: number;
  statuses: StatusPart[];
  months: { key: string; label: string; long: string; value: number }[];
  /** Null when requesters are not shown the category. */
  categories: { label: string; value: number }[] | null;
  /** Null when nothing was closed in the window. */
  resolve: { requests: number; minutes: number } | null;
};

/**
 * One person's dashboard. `zone` is the zone months are cut in (the reader's); `due` and `category`
 * say whether requesters are shown those properties (see dashboardVisibility).
 */
export async function loadPortalDashboard(who: string | DashboardScope, opts: { now?: Date; zone: string; due: boolean; category: boolean }): Promise<PortalDashboard> {
  const now = opts.now ?? new Date();
  const scope = typeof who === "string" ? ownScope(who) : who;
  const mine = scope.where;
  const buckets = monthBuckets(now, opts.zone);
  // Timestamps are kept in UTC without a zone, so instants are handed over as text (see requests/jobs.ts).
  const monthsFrom = buckets[0].start.toISOString();
  const resolveFrom = new Date(now.getTime() - RESOLVE_DAYS * DAY).toISOString();
  const [byStatus, statuses, overdue, closed30, monthRows, byCategory, [resolved]] = await Promise.all([
    db.request.groupBy({ by: ["statusId"], where: mine, _count: { _all: true } }),
    db.status.findMany({ select: { id: true, name: true, color: true, systemKey: true, statusType: true, stopTimer: true, sortOrder: true } }),
    opts.due ? db.request.count({ where: scopeFilterWhere("overdue", mine, now) }) : null,
    db.request.count({ where: scopeFilterWhere("closed30", mine, now) }),
    db.$queryRaw<{ month: string; n: number }[]>`
      SELECT to_char(date_trunc('month', (r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${opts.zone}), 'YYYY-MM') AS month, COUNT(*)::int AS n
      FROM "Request" r
      WHERE ${scope.sql} AND r."createdAt" >= ${monthsFrom}::timestamp
      GROUP BY 1`,
    opts.category ? db.request.groupBy({ by: ["categoryId"], where: mine, _count: { _all: true } }) : null,
    // From raised to resolved, on the clock on the wall: no working hours and no time on hold taken
    // off, as none of that is shown to requesters. Cancelled requests were not resolved.
    db.$queryRaw<{ n: number; seconds: number | null }[]>`
      SELECT COUNT(*)::int AS n, AVG(EXTRACT(EPOCH FROM (COALESCE(r."resolvedAt", r."closedAt") - r."createdAt")))::float8 AS seconds
      FROM "Request" r JOIN "Status" s ON s.id = r."statusId"
      WHERE ${scope.sql}
        AND s."statusType" = 'COMPLETED' AND (s."systemKey" IS NULL OR s."systemKey" NOT IN ('resolved', 'canceled'))
        AND COALESCE(r."closedAt", r."resolvedAt") >= ${resolveFrom}::timestamp`,
  ]);
  const counts = byStatus.map((g) => ({ statusId: g.statusId, count: g._count._all }));
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const sum = (keep: (s: (typeof statuses)[number]) => boolean) => counts.reduce((n, c) => (byId.has(c.statusId) && keep(byId.get(c.statusId)!) ? n + c.count : n), 0);
  const perMonth = new Map(monthRows.map((r) => [r.month, r.n]));

  let categories: PortalDashboard["categories"] = null;
  if (byCategory) {
    const ids = byCategory.map((g) => g.categoryId).filter((id): id is string => id !== null);
    const names = new Map((ids.length ? await db.category.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : []).map((c) => [c.id, c.name]));
    const named = byCategory.filter((g) => g.categoryId !== null).map((g) => ({ label: names.get(g.categoryId!) ?? "Unknown", value: g._count._all }));
    const none = byCategory.find((g) => g.categoryId === null)?._count._all ?? 0;
    // "No category" is its own last bar, never one of the top few and never part of "Other".
    categories = [...topWithOther(named), ...(none ? [{ label: "No category", value: none }] : [])];
  }

  return {
    total: counts.reduce((n, c) => n + c.count, 0),
    open: sum((s) => s.statusType === "IN_PROGRESS"),
    waiting: sum((s) => s.systemKey === "resolved" && s.statusType === "COMPLETED"),
    overdue,
    closed30,
    statuses: statusParts(counts, statuses),
    months: buckets.map((b) => ({ key: b.key, label: b.label, long: b.long, value: perMonth.get(b.key) ?? 0 })),
    categories,
    resolve: resolved && resolved.n > 0 && resolved.seconds !== null ? { requests: resolved.n, minutes: Math.max(0, resolved.seconds) / 60 } : null,
  };
}

/**
 * Whether the person can see requests elsewhere in the portal that this page leaves out: ones they
 * raised for someone else, their colleagues' or their team's (the wider views), or ones shared with
 * them. The page says so in one line.
 */
export async function seesOtherRequests(userId: string, wider: boolean): Promise<boolean> {
  if (wider) return true;
  const other = await db.request.findFirst({
    where: { isDeleted: false, requesterId: { not: userId }, OR: [{ createdById: userId }, { shares: { some: { userId } } }] },
    select: { id: true },
  });
  return other !== null;
}
