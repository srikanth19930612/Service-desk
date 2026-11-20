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
};

/**
 * The requests raised in the period that `user` may see (archived ones left out), the newest
 * ELAPSED_CAP at most, with their stays. Loaded in bulk: one query for the requests, one for their
 * history, one calendar per site. `onHold` tells a status that stops the clock, by name.
 */
export async function loadElapsedRequests(user: ScopedUser, period: ElapsedPeriod, now = new Date(), zone?: string) {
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
      status: { select: { name: true, statusType: true } },
      group: { select: { name: true } },
      technician: { select: { name: true } },
    },
  });
  const capped = requests.length > ELAPSED_CAP;
  const shown = requests.slice(0, ELAPSED_CAP);
  const ids = shown.map((r) => r.id);
  const [entries, holdStatuses] = await Promise.all([
    ids.length ? db.auditLog.findMany({ where: { entityType: "Request", entityId: { in: ids } }, orderBy: { createdAt: "asc" }, select: { entityId: true, createdAt: true, changes: true } }) : [],
    db.status.findMany({ where: { stopTimer: true }, select: { name: true } }),
  ]);
  const historyOf = new Map<string, { createdAt: Date; changes: unknown }[]>();
  for (const e of entries) {
    if (!e.entityId) continue;
    const list = historyOf.get(e.entityId) ?? [];
    list.push(e);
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
