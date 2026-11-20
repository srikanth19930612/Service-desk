// Phase 247: the reference's Request Timespent reports ("Total Time Elapsed under each Status",
// "... each Group", "... each Technician"): for the requests raised in a period, the time each spent
// at each value, from its history, in working time of its site's calendar (as Phase 244's tab), and
// the totals across them. Loaded in bulk: one query for the requests, one for their history, one
// calendar per site.
import { db } from "@/lib/db";
import { businessMinutesBetween, type BusinessCalendar } from "@/lib/requests/business-hours";
import { loadCalendar } from "@/lib/requests/calendar";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor, type ScopedUser } from "@/lib/requests/scope";
import { lifeEnd, movesOf, outsideHold, staysOf, sumByValue, timeByValue, type ElapsedField, type Measure, type Stay, type ValueTime } from "@/lib/requests/time-elapsed";
import { timeFilterSpan } from "@/lib/requests/time-filter";
import { getSetting } from "@/lib/settings";
import { viewerTimeZone } from "@/lib/time";

export const ELAPSED_BY = { status: "Status", group: "Group", technician: "Technician" } as const;
export type ElapsedBy = keyof typeof ELAPSED_BY;
export const isElapsedBy = (v: unknown): v is ElapsedBy => typeof v === "string" && Object.hasOwn(ELAPSED_BY, v);

/** Requests raised in: the request list's periods (Phase 238) that suit a report. */
export const ELAPSED_PERIODS = { last30: "Last 30 days", last90: "Last 90 days", this_month: "This month", last_month: "Last month", this_quarter: "This quarter", this_year: "This year", all: "All" } as const;
export type ElapsedPeriod = keyof typeof ELAPSED_PERIODS;
export const isElapsedPeriod = (v: unknown): v is ElapsedPeriod => typeof v === "string" && Object.hasOwn(ELAPSED_PERIODS, v);

/** Phase 271: the totals at each value (Phase 247), or each change one by one. */
export const ELAPSED_VIEWS = { totals: "Total time elapsed under each", changes: "Time elapsed by changes in" } as const;
export type ElapsedView = keyof typeof ELAPSED_VIEWS;
export const isElapsedView = (v: unknown): v is ElapsedView => typeof v === "string" && Object.hasOwn(ELAPSED_VIEWS, v);

/** What an empty value reads as for each choice. */
export const ELAPSED_NONE: Record<ElapsedBy, string> = { status: "—", group: "No group", technician: "Unassigned" };

/** At most this many requests (the newest raised) are worked out in one report. */
export const ELAPSED_CAP = 500;

export type ElapsedRow = { id: string; number: number; ref: string; subject: string; values: ValueTime[] };

/**
 * Phase 265: a request of a time-spent report with its history worked out: its stays at each status,
 * group and technician from creation to the end of its life, and the working-time measure of its
 * site's calendar.
 */
export type ElapsedRequest = {
  id: string;
  number: number;
  ref: string;
  subject: string;
  completed: boolean;
  end: Date;
  measure: Measure;
  status: Stay[];
  group: Stay[];
  technician: Stay[];
  /** Phase 271, read with `people`: who raised the request ("—" when its history does not say). */
  raisedBy?: string;
};

/** How a history entry's person reads, as on the request's History tab. */
const personOf = (actorType: string, name: string | null | undefined) => (actorType === "system" ? "System" : (name ?? "Someone"));

/**
 * The requests raised in the period that `user` may see (archived ones left out), the newest
 * ELAPSED_CAP at most, with their stays. Loaded in bulk: one query for the requests, one for their
 * history, one calendar per site. `onHold` tells a status that stops the clock, by name. With
 * `people` (Phase 271), each stay after the first carries who made its change, and the request who
 * raised it: their names in one more query.
 */
export async function loadElapsedRequests(user: ScopedUser, period: ElapsedPeriod, now = new Date(), zone?: string, options: { people?: boolean } = {}) {
  const scope = requestWhereFor(user, "view");
  if (!scope) return { requests: [] as ElapsedRequest[], capped: false, onHold: () => false };
  const settings = await getSetting("requests");
  // The period's days are the reader's (as the request list's Time Filter).
  const span = timeFilterSpan({ range: period, from: "", to: "" }, now, zone ?? viewerTimeZone());
  const requests = await db.request.findMany({
    where: { AND: [scope, { archivedAt: null }, ...(span ? [{ createdAt: span }] : [])] },
    orderBy: [{ createdAt: "desc" }, { number: "desc" }],
    take: ELAPSED_CAP + 1,
    select: {
      id: true,
      number: true,
      kind: true,
      subject: true,
      createdAt: true,
      closedAt: true,
      resolvedAt: true,
      siteId: true,
      createdById: true,
      status: { select: { name: true, statusType: true } },
      group: { select: { name: true } },
      technician: { select: { name: true } },
    },
  });
  const capped = requests.length > ELAPSED_CAP;
  const shown = requests.slice(0, ELAPSED_CAP);
  const ids = shown.map((r) => r.id);
  const [entries, holdStatuses] = await Promise.all([
    ids.length
      ? db.auditLog.findMany({ where: { entityType: "Request", entityId: { in: ids } }, orderBy: { createdAt: "asc" }, select: { entityId: true, createdAt: true, changes: true, action: true, actorId: true, actorType: true } })
      : [],
    db.status.findMany({ where: { stopTimer: true }, select: { name: true } }),
  ]);
  // Phase 271: the names of the people in the history (and of who created each request), in one query.
  const names = new Map<string, string>();
  if (options.people) {
    const userIds = new Set([...entries.map((e) => e.actorId), ...shown.map((r) => r.createdById)].filter((x): x is string => Boolean(x)));
    for (const u of await db.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true } })) names.set(u.id, u.name);
  }
  const historyOf = new Map<string, { createdAt: Date; changes: unknown; by?: string | null }[]>();
  const raisedByOf = new Map<string, string>();
  for (const e of entries) {
    if (!e.entityId) continue;
    const by = personOf(e.actorType, e.actorId ? names.get(e.actorId) : null);
    if (options.people && e.action === "request.created" && !raisedByOf.has(e.entityId)) raisedByOf.set(e.entityId, by);
    const list = historyOf.get(e.entityId) ?? [];
    list.push(options.people ? { createdAt: e.createdAt, changes: e.changes, by } : { createdAt: e.createdAt, changes: e.changes });
    historyOf.set(e.entityId, list);
  }
  // One calendar per site (and one for requests without a site).
  const calendars = new Map<string | null, BusinessCalendar>();
  for (const siteId of new Set(shown.map((r) => r.siteId))) calendars.set(siteId, await loadCalendar(siteId));
  const held = new Set(holdStatuses.map((s) => s.name));
  const onHold = (name: string | null) => name !== null && held.has(name);

  const loaded: ElapsedRequest[] = shown.map((r) => {
    const calendar = calendars.get(r.siteId)!;
    const measure: Measure = (from, to) => businessMinutesBetween(from, to, calendar);
    const completed = r.status.statusType === "COMPLETED";
    const end = lifeEnd({ completed, closedAt: r.closedAt, resolvedAt: r.resolvedAt }, now);
    const history = historyOf.get(r.id) ?? [];
    const stays = (field: ElapsedField, current: string | null) => staysOf(r.createdAt, end, movesOf(history, field), current);
    return {
      id: r.id,
      number: r.number,
      ref: formatRef(r, settings),
      subject: r.subject,
      completed,
      end,
      measure,
      status: stays("statusId", r.status.name),
      group: stays("groupId", r.group?.name ?? null),
      technician: stays("technicianId", r.technician?.name ?? null),
      // Who raised it: its history's first entry, else who created it, else not known.
      ...(options.people ? { raisedBy: raisedByOf.get(r.id) ?? (r.createdById ? names.get(r.createdById) : undefined) ?? "—" } : {}),
    };
  });
  return { requests: loaded, capped, onHold };
}

export async function timeElapsedReport(user: ScopedUser, by: ElapsedBy, period: ElapsedPeriod, now = new Date(), zone?: string) {
  const { requests, capped, onHold } = await loadElapsedRequests(user, period, now, zone);
  const rows: ElapsedRow[] = requests.map((r) => {
    const stays = by === "status" ? r.status : by === "group" ? r.group : r.technician;
    // Group and technician times leave out the time on hold, as on the request's own tab (Phase 244).
    const values = by === "status" ? timeByValue(stays, r.measure) : timeByValue(stays, outsideHold(r.measure, r.status.filter((s) => onHold(s.value))));
    return { id: r.id, number: r.number, ref: r.ref, subject: r.subject, values };
  });
  return { rows, summary: sumByValue(rows.map((r) => r.values)), capped };
}

/** Phase 271: one stay of a request at a value, from the change that began it to the next. */
export type ElapsedChange = {
  value: string | null;
  from: Date;
  to: Date;
  minutes: number;
  /** Who made the change; for the first stay, who raised the request. */
  by: string;
  first: boolean;
  /** The request's current value while it is open: the stay runs on. */
  ongoing: boolean;
  /** The last stay of a completed request that began as its life ended (its closing status): no time. */
  ended: boolean;
};
export type ElapsedChangesRow = { id: string; number: number; ref: string; subject: string; changes: ElapsedChange[] };

/**
 * Phase 271: the reference's "Time Elapsed by Changes in Status / Group / Technician": for the
 * requests raised in the period, each stay one by one in time order, from the change that began it to
 * the next, with its working time and who made the change. Group and technician times leave out time
 * on hold, as the totals do, so a value's rows add up to its line in the totals report.
 */
export async function timeChangesReport(user: ScopedUser, by: ElapsedBy, period: ElapsedPeriod, now = new Date(), zone?: string) {
  const { requests, capped, onHold } = await loadElapsedRequests(user, period, now, zone, { people: true });
  let count = 0;
  const rows: ElapsedChangesRow[] = requests.map((r) => {
    const stays = by === "status" ? r.status : by === "group" ? r.group : r.technician;
    const measure = by === "status" ? r.measure : outsideHold(r.measure, r.status.filter((s) => onHold(s.value)));
    const changes = stays.map((s, i): ElapsedChange => {
      const last = i === stays.length - 1;
      return {
        value: s.value,
        from: s.from,
        to: s.to,
        minutes: Math.max(0, measure(s.from, s.to)),
        by: i === 0 ? (r.raisedBy ?? "—") : (s.by ?? "—"),
        first: i === 0,
        ongoing: last && !r.completed,
        ended: last && r.completed && s.to <= s.from,
      };
    });
    count += changes.length;
    return { id: r.id, number: r.number, ref: r.ref, subject: r.subject, changes };
  });
  return { rows, capped, changes: count };
}