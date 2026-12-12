// Phase 387: "What stands out" on the Helpdesk dashboard. First the alert levels an administrator
// set (Setup > Dashboards > Alert levels) that a number has reached, then up to five sentences on
// what moved against the period before: overdue or backlog rising, the share within target or
// the time to resolve moving, a busy day, a technician carrying far more than the team's average,
// requests waiting without a technician, a category rising. Everything is counted on the
// dashboard as the viewer sees it (their scope, its site, group and filters), so it matches the
// numbers beside it; each line opens the requests it is about. The rules are in
// lib/dashboards/insights.
import { CircleAlert, CircleCheck, Info, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { DateTime } from "luxon";
import { cx } from "@/components/ui";
import { db } from "@/lib/db";
import { alertLevels } from "@/lib/dashboards/alerts";
import { dailyCounts, FORECAST_WEEKS, workloadRows } from "@/lib/dashboards/analytics";
import { crossedAlerts, insightsOf, type AlertMetric, type InsightTone } from "@/lib/dashboards/insights";
import { kpis, lastDays, type Kpi } from "@/lib/dashboards/kpis";
import { appTimeZone } from "@/lib/time";
import { AllClear, Frame } from "./dashboard-charts";
import { kpiRows, spanOf } from "./dashboard-kpis";
import { advOf, listHref, type WidgetCtx } from "./dashboard-widgets";

const TONE: Record<InsightTone, { icon: typeof Info; className: string; word: string }> = {
  bad: { icon: CircleAlert, className: "text-red-600", word: "Worse" },
  info: { icon: Info, className: "text-indigo-600", word: "Note" },
  good: { icon: CircleCheck, className: "text-green-600", word: "Better" },
};

export async function Insights({ ctx }: { ctx: WidgetCtx }) {
  const zone = appTimeZone();
  const today = DateTime.fromJSDate(ctx.now, { zone }).startOf("day");
  const todayIso = today.toISODate()!;
  const yesterdayIso = today.minus({ days: 1 }).toISODate()!;
  const { period, compareName } = ctx.range;
  const running = period.to.toMillis() >= ctx.now.getTime() - 60_000;
  const historyFrom = today.minus({ weeks: FORECAST_WEEKS });
  const unassignedOpen = { AND: [ctx.open, { technicianId: null }] };
  const [rows, open, late, unassigned, history, waiting, levels] = await Promise.all([
    kpiRows(ctx.scope, period),
    db.request.findMany({ where: ctx.open, select: { id: true, technicianId: true, technician: { select: { name: true } }, createdAt: true } }),
    db.request.findMany({ where: { AND: [ctx.open, ctx.overdue] }, select: { id: true } }),
    db.request.count({ where: unassignedOpen }),
    db.request.findMany({ where: { AND: [ctx.scope, { createdAt: { gte: historyFrom.toJSDate(), lt: ctx.now } }] }, select: { createdAt: true } }),
    db.request.count({ where: { AND: [unassignedOpen, { createdAt: { lt: today.toJSDate() } }] } }),
    alertLevels(),
  ]);
  const backlog = open.length;
  const overdue = late.length;
  const list = kpis(rows, period, ctx.now, running ? { backlog, overdue } : undefined);
  const span = spanOf(period);

  // Today against a usual same weekday: the 4 same weekdays before today.
  const counts = dailyCounts(
    history.map((r) => r.createdAt),
    historyFrom,
    FORECAST_WEEKS * 7 + 1,
  );
  const receivedToday = counts[FORECAST_WEEKS * 7];
  const usual = [0, 7, 14, 21].reduce((a, i) => a + counts[i], 0) / FORECAST_WEEKS;

  // Categories raised in the period against the period before (only with a comparison).
  const categories = compareName ? await categoryChange(ctx, period.from.toJSDate(), period.to.toJSDate(), period.previousFrom.toJSDate(), period.previousTo.toJSDate(), span) : [];

  const lateIds = new Set(late.map((r) => r.id));
  const { rows: load, average } = workloadRows(
    open.map((r) => ({ technicianId: r.technicianId, name: r.technician?.name ?? null, createdAt: r.createdAt, overdue: lateIds.has(r.id) })),
    ctx.now,
  );

  const hrefs: Partial<Record<Kpi["key"], string>> = {
    received: listHref(ctx, { view: "all", created: span }),
    "sla-met": listHref(ctx, { view: "all", completed: span }),
    "resolution-time": listHref(ctx, { view: "all", completed: span }),
    ...(running ? { backlog: listHref(ctx, { view: "open" }), overdue: listHref(ctx, { view: "overdue" }) } : {}),
  };
  const insights = insightsOf({
    kpis: list,
    compareName,
    today: { received: receivedToday, usual, weekday: today.toFormat("cccc"), href: listHref(ctx, { view: "all", created: todayIso }) },
    workload: load.filter((w) => w.id !== null).map((w) => ({ name: w.name, open: w.open, ratio: w.ratio, href: listHref(ctx, { view: "open", technician: w.id! }) })),
    average,
    categories,
    waitingOverADay: { count: waiting, href: listHref(ctx, { view: "open", technician: "none", created: `2000-01-01..${yesterdayIso}` }) },
    hrefs,
  });

  // The alert levels, on the last 7 days' share within target whatever the period shown.
  const week = ctx.range.range === "7d" && running ? null : lastDays(7, ctx.now, zone);
  const withinTarget = week ? kpis(await kpiRows(ctx.scope, week), week, ctx.now).find((k) => k.key === "sla-met")!.value : list.find((k) => k.key === "sla-met")!.value;
  const weekSpan = spanOf(week ?? period);
  const alerts = crossedAlerts(levels, { overdue, unassigned, backlog, receivedToday, withinTarget });
  const alertHref: Record<AlertMetric, string> = {
    overdue: listHref(ctx, { view: "overdue" }),
    unassigned: listHref(ctx, { view: "open", technician: "none" }),
    backlog: listHref(ctx, { view: "open" }),
    receivedToday: listHref(ctx, { view: "all", created: todayIso }),
    withinTarget: listHref(ctx, { view: "all", completed: weekSpan }),
  };

  return (
    <Frame dashboard={ctx.dashboard} title="What stands out">
      {alerts.length ? (
        <ul aria-label="Alerts" className="mb-3 space-y-2">
          {alerts.map((a) => (
            <li key={a.metric} className="flex items-center gap-2.5 rounded-lg bg-red-50 px-3 py-2 text-[0.875rem] text-red-900">
              <TriangleAlert className="h-4 w-4 shrink-0 text-red-600" aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="sr-only">Alert: </span>
                {a.text}
              </span>
              <Link href={alertHref[a.metric]} aria-label={`Show the requests: ${a.text}`} className="shrink-0 text-[0.8125rem] font-semibold text-red-800 hover:underline">
                Show
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {insights.length ? (
        <ul aria-label="Call-outs" className="divide-y divide-sd-border">
          {insights.map((i) => {
            const tone = TONE[i.tone];
            const Icon = tone.icon;
            return (
              <li key={i.key} className="flex items-center gap-2.5 py-2 text-[0.875rem] text-sd-text">
                <Icon className={cx("h-4 w-4 shrink-0", tone.className)} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="sr-only">{tone.word}: </span>
                  {i.text}
                </span>
                {i.href ? (
                  <Link href={i.href} aria-label={`Show the requests: ${i.text}`} className="shrink-0 text-[0.8125rem] font-semibold text-indigo-700 hover:underline">
                    Show
                  </Link>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : alerts.length ? null : (
        <AllClear>{compareName ? `Nothing stands out: no alert level is reached, and no number moved much against ${compareName}.` : "Nothing stands out: no alert level is reached."}</AllClear>
      )}
    </Frame>
  );
}

/** Requests raised per category in the period and the one before, with a list link for each. */
async function categoryChange(ctx: WidgetCtx, from: Date, to: Date, previousFrom: Date, previousTo: Date, span: string) {
  const [now, before] = await Promise.all([
    db.request.groupBy({ by: ["categoryId"], where: { AND: [ctx.scope, { createdAt: { gte: from, lt: to } }, { categoryId: { not: null } }] }, _count: { _all: true } }),
    db.request.groupBy({ by: ["categoryId"], where: { AND: [ctx.scope, { createdAt: { gte: previousFrom, lt: previousTo } }, { categoryId: { not: null } }] }, _count: { _all: true } }),
  ]);
  const ids = now.map((r) => r.categoryId!).filter(Boolean);
  const names = new Map((await db.category.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
  return now.map((r) => ({
    name: names.get(r.categoryId!) ?? "Unknown",
    current: r._count._all,
    previous: before.find((b) => b.categoryId === r.categoryId)?._count._all ?? 0,
    href: listHref(ctx, { view: "all", created: span, adv: advOf("categoryId", r.categoryId!) }),
  }));
}
