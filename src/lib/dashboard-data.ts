// Data for the Home dashboard's trend and SLA widgets (the reference's "Requests last week",
// "Requests approaching SLA violation", "SLA violated requests", "Unassigned and open requests").
import { DateTime } from "luxon";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";

export const TREND_PERIODS = {
  "last-week": "Requests last week",
  "this-week": "Requests this week",
  "this-month": "Requests this month",
  "last-month": "Requests last month",
} as const;
export type TrendPeriod = keyof typeof TREND_PERIODS;

export const trendPeriod = (v: unknown): TrendPeriod => (typeof v === "string" && v in TREND_PERIODS ? (v as TrendPeriod) : "last-week");

/**
 * The days a period covers, up to today: the last 7 days, this week from the instance's first
 * weekday, this month from the 1st, or the whole of last month.
 */
export function trendDays(period: TrendPeriod, now: Date, zone: string, firstWeekday = 1): DateTime[] {
  const today = DateTime.fromJSDate(now, { zone }).startOf("day");
  const lastMonth = today.minus({ months: 1 }).startOf("month");
  const from =
    period === "last-week" ? today.minus({ days: 6 }) : period === "this-week" ? today.minus({ days: (today.weekday - firstWeekday + 7) % 7 }) : period === "this-month" ? today.startOf("month") : lastMonth;
  const to = period === "last-month" ? lastMonth.endOf("month").startOf("day") : today;
  return Array.from({ length: Math.round(to.diff(from, "days").days) + 1 }, (_, i) => from.plus({ days: i }));
}

export type TrendSeries = { key: "inbound" | "overdue" | "completed"; label: string; values: number[] };

/**
 * Per day of the period: requests received, requests whose resolution target fell that day and
 * was missed, and requests resolved or closed.
 */
export async function requestTrend(scope: Prisma.RequestWhereInput, days: DateTime[], now: Date): Promise<TrendSeries[]> {
  const from = days[0].toJSDate();
  const end = days[days.length - 1].plus({ days: 1 }).toJSDate();
  const [created, due, done] = await Promise.all([
    db.request.findMany({ where: { AND: [scope, { createdAt: { gte: from, lt: end } }] }, select: { createdAt: true }, take: 50_000 }),
    db.request.findMany({
      where: {
        AND: [
          scope,
          { resolutionDueAt: { gte: from, lt: end } },
          { OR: [{ isOverdue: true }, { status: { statusType: "IN_PROGRESS" }, slaPausedAt: null, resolutionDueAt: { lt: now } }] },
        ],
      },
      select: { resolutionDueAt: true },
      take: 50_000,
    }),
    db.request.findMany({
      where: { AND: [scope, { status: { statusType: "COMPLETED" } }, { OR: [{ resolvedAt: { gte: from, lt: end } }, { resolvedAt: null, closedAt: { gte: from, lt: end } }] }] },
      select: { resolvedAt: true, closedAt: true },
      take: 50_000,
    }),
  ]);
  const zone = days[0].zoneName!;
  const perDay = (dates: Date[]) => {
    const counts = new Map<string, number>();
    for (const d of dates) {
      const k = DateTime.fromJSDate(d, { zone }).toISODate()!;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return days.map((d) => counts.get(d.toISODate()!) ?? 0);
  };
  return [
    { key: "inbound", label: "Inbound", values: perDay(created.map((r) => r.createdAt)) },
    { key: "overdue", label: "Overdue", values: perDay(due.map((r) => r.resolutionDueAt!)) },
    { key: "completed", label: "Completed", values: perDay(done.map((r) => (r.resolvedAt ?? r.closedAt)!)) },
  ];
}

/** The reference's three bands: open requests due within 60, 60–120 and 120–180 minutes. */
export const SLA_BANDS = [60, 120, 180] as const;

/** Open requests on the clock, not yet overdue, by how soon their resolution is due. */
export async function approachingSla(open: Prisma.RequestWhereInput, now: Date) {
  return Promise.all(
    SLA_BANDS.map(async (mins, i) => {
      const lo = i === 0 ? 0 : SLA_BANDS[i - 1];
      const value = await db.request.count({
        where: { AND: [open, { slaPausedAt: null, isOverdue: false, resolutionDueAt: { gte: new Date(now.getTime() + lo * 60_000), lt: new Date(now.getTime() + mins * 60_000) } }] },
      });
      return { minutes: mins, from: lo, value };
    }),
  );
}
