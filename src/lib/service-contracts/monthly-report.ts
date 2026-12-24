// Phase 424: the monthly service report for one customer: what was raised and completed in a
// calendar month, how the promised times were kept, the time logged, the visits and what is still
// open. Read only. The reader sees only the requests and contracts their own rights allow.
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { monthRange, namedMonth } from "@/lib/reports/period";
import { requestWhereFor } from "@/lib/requests/scope";
import { appTimeZone } from "@/lib/time";
import { serviceContractWhereFor } from "./service";
import { DAY_MS, KIND_SHORT, SUPPORT_HOURS, serviceContractRef } from "./terms";

export type Kept = { met: number; missed: number };
type RequestLine = { number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string; status: string; priority: string | null; createdAt: Date; resolvedAt: Date | null };
type VisitLine = { plannedFor: Date; doneOn: Date | null; site: string | null; note: string | null; contract: string };

export type MonthlyServiceReport = {
  customer: { id: string; name: string };
  zone: string;
  month: { since: Date; until: Date; label: string; key: string; previous: string; next: string };
  raised: number;
  completed: number;
  openAtEnd: number;
  /** First responses of the requests raised in the month that had a response time promised. */
  response: Kept;
  /** Resolutions of the requests completed in the month that had a resolution time promised. */
  resolution: Kept;
  averageResolutionHours: number | null;
  hoursLogged: number;
  byPriority: { name: string; raised: number }[];
  byCategory: { name: string; raised: number }[];
  /** Null: the reader may not see contracts. */
  /** `terms` (Phase 429): the support hours and the uptime promised, when the contract says. */
  contracts: { ref: string; name: string; kind: string; startDate: Date; endDate: Date; terms: string | null }[] | null;
  visitsDone: VisitLine[];
  visitsMissed: VisitLine[];
  visitsNext: VisitLine[];
  completedList: RequestLine[];
  openList: RequestLine[];
};

/** A promised time was kept when the thing happened by it; missed when it happened later, or has not happened and the time has passed. */
export function kept(rows: { due: Date | null; at: Date | null }[], asOf: Date): Kept {
  let met = 0;
  let missed = 0;
  for (const r of rows) {
    if (!r.due) continue;
    if (r.at ? r.at.getTime() <= r.due.getTime() : r.due.getTime() >= asOf.getTime()) {
      // Not happened yet and still inside its time: neither kept nor missed.
      if (r.at) met++;
    } else missed++;
  }
  return { met, missed };
}

const tally = (names: (string | null)[], none: string) => {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n ?? none, (counts.get(n ?? none) ?? 0) + 1);
  return [...counts].map(([name, raised]) => ({ name, raised })).sort((a, b) => b.raised - a.raised || a.name.localeCompare(b.name));
};

/** The report, or null when there is no such customer or the reader may not see requests. `month` is 2027-03; anything else means last month. */
export async function monthlyServiceReport(user: CurrentUser, customerId: string, month: string | null | undefined, now = new Date()): Promise<MonthlyServiceReport | null> {
  const scope = requestWhereFor(user, "view");
  if (!scope) return null;
  const [customer, site] = await Promise.all([
    db.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true } }),
    db.site.findFirst({ orderBy: { createdAt: "asc" }, select: { timeZone: true } }),
  ]);
  if (!customer) return null;
  const zone = site?.timeZone ?? appTimeZone();
  const last = monthRange("lastMonth", zone, now);
  const m = namedMonth(month, zone) ?? { ...last, key: monthKey(last.since, zone) };
  const mine = { AND: [scope, { customerId, isDeleted: false }] };
  const inMonth = { gte: m.since, lt: m.until };
  const line = { number: true, kind: true, subject: true, createdAt: true, resolvedAt: true, status: { select: { name: true } }, priority: { select: { name: true } } } as const;
  const asLine = (r: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST"; subject: string; createdAt: Date; resolvedAt: Date | null; status: { name: string }; priority: { name: string } | null }): RequestLine => ({
    number: r.number,
    kind: r.kind,
    subject: r.subject,
    status: r.status.name,
    priority: r.priority?.name ?? null,
    createdAt: r.createdAt,
    resolvedAt: r.resolvedAt,
  });

  const [raisedRows, completedRows, openRows, openAtEnd, logged] = await Promise.all([
    db.request.findMany({ where: { AND: [mine, { createdAt: inMonth }] }, select: { responseDueAt: true, firstRespondedAt: true, priority: { select: { name: true } }, category: { select: { name: true } } } }),
    db.request.findMany({ where: { AND: [mine, { resolvedAt: inMonth }] }, orderBy: { resolvedAt: "asc" }, select: { ...line, resolutionDueAt: true } }),
    db.request.findMany({ where: { AND: [mine, { createdAt: { lt: m.until } }, { OR: [{ resolvedAt: null }, { resolvedAt: { gte: m.until } }] }] }, orderBy: { createdAt: "asc" }, take: 100, select: line }),
    db.request.count({ where: { AND: [mine, { createdAt: { lt: m.until } }, { OR: [{ resolvedAt: null }, { resolvedAt: { gte: m.until } }] }] } }),
    db.worklog.aggregate({ _sum: { minutes: true }, where: { startedAt: inMonth, request: mine } }),
  ]);
  // Judged at the end of the month, or now while the month is still running.
  const asOf = m.until.getTime() < now.getTime() ? m.until : now;
  const hours = completedRows.map((r) => (r.resolvedAt!.getTime() - r.createdAt.getTime()) / 3_600_000);

  const contractScope = serviceContractWhereFor(user, "view");
  let contracts: MonthlyServiceReport["contracts"] = null;
  let visits: VisitLine[] = [];
  if (contractScope) {
    const held = await db.serviceContract.findMany({
      where: { AND: [contractScope, { customerId, startDate: { lt: m.until }, endDate: { gte: new Date(m.since.getTime() - DAY_MS) }, OR: [{ canceledAt: null }, { canceledAt: { gte: m.since } }] }] },
      orderBy: { number: "asc" },
      select: { number: true, name: true, kind: true, startDate: true, endDate: true, supportHours: true, uptimeTarget: true },
    });
    contracts = held.map((c) => ({
      ref: serviceContractRef(c.number),
      name: c.name,
      kind: KIND_SHORT[c.kind],
      startDate: c.startDate,
      endDate: c.endDate,
      terms:
        [c.supportHours && c.supportHours in SUPPORT_HOURS ? `support ${SUPPORT_HOURS[c.supportHours as keyof typeof SUPPORT_HOURS]}` : "", c.uptimeTarget ? `uptime target ${Number(c.uptimeTarget)}%` : ""].filter(Boolean).join(", ") || null,
    }));
    const nextUntil = monthRange("thisMonth", zone, new Date(m.until.getTime() + DAY_MS)).until;
    const rows = await db.serviceVisit.findMany({
      where: { contract: { AND: [contractScope, { customerId }] }, OR: [{ doneOn: inMonth }, { doneOn: null, plannedFor: { gte: new Date(m.since.getTime() - DAY_MS), lt: nextUntil } }] },
      orderBy: { plannedFor: "asc" },
      select: { plannedFor: true, doneOn: true, note: true, site: { select: { name: true } }, contract: { select: { number: true, name: true, canceledAt: true } } },
    });
    visits = rows.filter((v) => v.doneOn || !v.contract.canceledAt).map((v) => ({ plannedFor: v.plannedFor, doneOn: v.doneOn, site: v.site?.name ?? null, note: v.note, contract: `${serviceContractRef(v.contract.number)} ${v.contract.name}` }));
  }
  // A planned day is a UTC midnight: it belongs to the month whose days it names.
  const dayIn = (d: Date, since: Date, until: Date) => d.getTime() >= since.getTime() - DAY_MS / 2 && d.getTime() < until.getTime() - DAY_MS / 2;

  return {
    customer,
    zone,
    month: { ...m, previous: monthKey(new Date(m.since.getTime() - DAY_MS), zone), next: monthKey(new Date(m.until.getTime() + DAY_MS), zone) },
    raised: raisedRows.length,
    completed: completedRows.length,
    openAtEnd,
    response: kept(raisedRows.map((r) => ({ due: r.responseDueAt, at: r.firstRespondedAt })), asOf),
    resolution: kept(completedRows.map((r) => ({ due: r.resolutionDueAt, at: r.resolvedAt })), asOf),
    averageResolutionHours: hours.length ? hours.reduce((a, b) => a + b, 0) / hours.length : null,
    hoursLogged: (logged._sum.minutes ?? 0) / 60,
    byPriority: tally(raisedRows.map((r) => r.priority?.name ?? null), "No priority"),
    byCategory: tally(raisedRows.map((r) => r.category?.name ?? null), "No category").slice(0, 10),
    contracts,
    visitsDone: visits.filter((v) => v.doneOn),
    visitsMissed: visits.filter((v) => !v.doneOn && dayIn(v.plannedFor, m.since, m.until) && v.plannedFor.getTime() + 1.5 * DAY_MS <= asOf.getTime()),
    visitsNext: visits.filter((v) => !v.doneOn && v.plannedFor.getTime() >= m.until.getTime() - DAY_MS / 2),
    completedList: completedRows.slice(0, 200).map(asLine),
    openList: openRows.map(asLine),
  };
}

/** 2027-03 for the month a moment falls in, in a time zone. */
function monthKey(at: Date, zone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit" }).formatToParts(at);
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}`;
}