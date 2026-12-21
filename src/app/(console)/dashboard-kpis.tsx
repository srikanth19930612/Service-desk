// Phase 383: the Helpdesk dashboard's key numbers: six cards, each with its value for the period,
// the change against the period before (an arrow and words, never colour alone) and a sparkline.
// A card opens the requests it counts (in the drill-down pop-up first, as other numbers do).
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { cx } from "@/components/ui";
import { db } from "@/lib/db";
import type { OpenLoad } from "@/lib/dashboards/analytics";
import { deltaOf, formatNumber, kpis, type Kpi, type KpiPeriod, type KpiRow } from "@/lib/dashboards/kpis";
import { listHref, type WidgetCtx } from "./dashboard-widgets";

/** The requests the numbers need: open ones, and those finished since the previous period began. */
export async function kpiRows(scope: Prisma.RequestWhereInput, period: KpiPeriod): Promise<KpiRow[]> {
  const since = period.previousFrom.toJSDate();
  const rows = await db.request.findMany({
    where: {
      AND: [
        scope,
        { createdAt: { lt: period.to.toJSDate() } },
        { OR: [{ status: { statusType: "IN_PROGRESS" } }, { resolvedAt: { gte: since } }, { resolvedAt: null, closedAt: { gte: since } }, { createdAt: { gte: since } }] },
      ],
    },
    select: { createdAt: true, resolvedAt: true, closedAt: true, resolutionDueAt: true },
  });
  // Finished as the dashboard dates it: resolved, else closed (completedInWhere).
  return rows.map((r) => ({ createdAt: r.createdAt, doneAt: r.resolvedAt ?? r.closedAt, dueAt: r.resolutionDueAt }));
}

const keptRows = new WeakMap<WidgetCtx, Promise<KpiRow[]>>();
/** The same rows for the widgets of one dashboard: the key numbers and "What stands out" both need them. */
export function kpiRowsOf(ctx: WidgetCtx): Promise<KpiRow[]> {
  const kept = keptRows.get(ctx);
  if (kept) return kept;
  const rows = kpiRows(ctx.scope, ctx.range.period);
  keptRows.set(ctx, rows);
  return rows;
}

const keptLoads = new WeakMap<WidgetCtx, Promise<OpenLoad[]>>();
/**
 * Open and overdue requests per technician, counted by the database (Phase 396), once for the widgets of one
 * dashboard. Overdue as every other number on it counts it (ctx.overdue), so they agree.
 */
export function openLoads(ctx: WidgetCtx): Promise<OpenLoad[]> {
  const kept = keptLoads.get(ctx);
  if (kept) return kept;
  const loads = (async () => {
    const [open, late] = await Promise.all([
      db.request.groupBy({ by: ["technicianId"], where: ctx.open, _count: { _all: true }, _min: { createdAt: true } }),
      db.request.groupBy({ by: ["technicianId"], where: { AND: [ctx.open, ctx.overdue] }, _count: { _all: true } }),
    ]);
    const names = new Map((await db.user.findMany({ where: { id: { in: open.flatMap((r) => r.technicianId ?? []) } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
    const overdue = new Map(late.map((r) => [r.technicianId, r._count._all]));
    return open.map((r) => ({ technicianId: r.technicianId, name: r.technicianId ? (names.get(r.technicianId) ?? null) : null, open: r._count._all, overdue: overdue.get(r.technicianId) ?? 0, oldest: r._min.createdAt ?? ctx.now }));
  })();
  keptLoads.set(ctx, loads);
  return loads;
}

/** yyyy-mm-dd..yyyy-mm-dd for the request list: the period's first and last day. */
export const spanOf = (p: KpiPeriod) => `${p.from.toISODate()}..${p.to.minus({ milliseconds: 1 }).toISODate()}`;

export async function KeyNumbers({ ctx }: { ctx: WidgetCtx }) {
  // Phase 385: the dashboard's period (the last 7 days unless chosen) and its comparison.
  const { period, compareName } = ctx.range;
  // A period still running reads the open backlog and overdue now, with the list's own rules;
  // one already over reads them at its end, which no list shows, so those two open nothing.
  const running = period.to.toMillis() >= ctx.now.getTime() - 60_000;
  const [rows, backlog, overdue] = await Promise.all([
    kpiRowsOf(ctx),
    running ? db.request.count({ where: ctx.open }) : null,
    running ? db.request.count({ where: { AND: [ctx.open, ctx.overdue] } }) : null,
  ]);
  const list = kpis(rows, period, ctx.now, running ? { backlog: backlog!, overdue: overdue! } : undefined);
  const span = spanOf(period);
  const hrefOf: Record<Kpi["key"], string | null> = {
    received: listHref(ctx, { view: "all", created: span }),
    resolved: listHref(ctx, { view: "all", completed: span }),
    backlog: running ? listHref(ctx, { view: "open" }) : null,
    overdue: running ? listHref(ctx, { view: "overdue" }) : null,
    "sla-met": listHref(ctx, { view: "all", completed: span }),
    "resolution-time": listHref(ctx, { view: "all", completed: span }),
  };
  return (
    <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @3xl:grid-cols-6">
      {list.map((k) => (
        <KpiCard key={k.key} kpi={k} href={hrefOf[k.key]} periodName={compareName} bucket={period.bucket} ended={!running} />
      ))}
    </section>
  );
}

/** What each number measures, on hover. */
const HINT: Record<Kpi["key"], string> = {
  received: "Requests raised in the period",
  resolved: "Requests resolved (or closed without a resolution time) in the period",
  backlog: "Open requests now; the line shows how many were open at the end of each day",
  overdue: "Open requests past their resolution target now; the line shows each day's end",
  "sla-met": "Share of the requests resolved in the period that met their resolution target",
  "resolution-time": "Median time from raising to resolving, for requests resolved in the period",
};

const ENDED_HINT = {
  backlog: "Requests open at the end of the period",
  overdue: "Requests open and past their resolution target at the end of the period",
} as const;

const TONE = {
  good: "bg-green-50 text-green-700",
  bad: "bg-red-50 text-red-700",
  neutral: "bg-slate-100 text-slate-600",
} as const;

/**
 * One key number. `periodName` is what it is compared with (null: no comparison); `href` null
 * draws it as a figure that opens nothing (Phase 385: the backlog at the end of a past period).
 */
export function KpiCard({ kpi, href, periodName, bucket, ended = false }: { kpi: Kpi; href: string | null; periodName: string | null; bucket: "day" | "week"; ended?: boolean }) {
  const delta = periodName ? deltaOf(kpi, periodName) : null;
  const value = formatNumber(kpi.value, kpi.unit);
  const Arrow = delta?.direction === "up" ? ArrowUpRight : delta?.direction === "down" ? ArrowDownRight : ArrowRight;
  const instant = kpi.key === "backlog" || kpi.key === "overdue";
  const label = `${kpi.label}${instant && ended ? " at the end of the period" : ""}: ${value}${delta ? `, ${delta.spoken}` : ""}`;
  const className = "group flex min-w-0 flex-col rounded-xl bg-white px-4 pb-3 pt-3.5 shadow-card";
  const body = (
    <>
      <span className="truncate text-[0.8125rem] font-semibold text-sd-muted" title={instant && ended ? ENDED_HINT[kpi.key as "backlog" | "overdue"] : HINT[kpi.key]}>
        {kpi.label}
      </span>
      <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[1.75rem] font-extrabold leading-none tracking-[-0.03em] text-sd-title">{value}</span>
        {delta ? (
          <span className={cx("inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[0.6875rem] font-bold", TONE[delta.tone])}>
            <Arrow className="h-3 w-3" strokeWidth={2.6} aria-hidden />
            {delta.text}
          </span>
        ) : null}
      </span>
      <Sparkline values={kpi.spark} label={`${kpi.label} per ${bucket}`} />
      {periodName ? (
        <span className="mt-1 truncate text-[0.6875rem] text-sd-muted">
          {kpi.previous === null ? `Nothing to compare in ${periodName}` : `${formatNumber(kpi.previous, kpi.unit)} in ${periodName}`}
        </span>
      ) : null}
    </>
  );
  return href ? (
    <Link href={href} data-kpi={kpi.key} aria-label={label} className={cx(className, "transition hover:-translate-y-0.5 hover:shadow-pop focus-visible:-translate-y-0.5")}>
      {body}
    </Link>
  ) : (
    <div role="group" data-kpi={kpi.key} aria-label={label} className={className}>
      {body}
    </div>
  );
}

/**
 * A small line of the values over the period: a 2px accent line over a 10% wash, the latest value
 * marked. Gaps (nothing to measure) break the line rather than reading as zero.
 */
export function Sparkline({ values, label, className }: { values: (number | null)[]; label: string; className?: string }) {
  const W = 160;
  const H = 36;
  const pad = 4;
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return <span className={cx("mt-2 block h-9", className)} aria-hidden />;
  const min = Math.min(...known);
  const max = Math.max(...known);
  const x = (i: number) => pad + (i * (W - 2 * pad)) / Math.max(1, values.length - 1);
  const y = (v: number) => (max === min ? H / 2 : H - pad - ((v - min) / (max - min)) * (H - 2 * pad));
  // Runs of known values, each drawn as its own line and wash.
  const runs: { i: number; v: number }[][] = [];
  values.forEach((v, i) => {
    if (v === null) return;
    const last = runs.at(-1);
    if (last && last.at(-1)!.i === i - 1) last.push({ i, v });
    else runs.push([{ i, v }]);
  });
  const lastIndex = values.findLastIndex((v) => v !== null);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cx("mt-2 h-auto w-full overflow-visible text-indigo-500", className)} role="img" aria-label={`${label}: ${values.map((v) => (v === null ? "none" : v)).join(", ")}`}>
      {runs.map((run, n) => {
        const line = run.map((p) => `${x(p.i)},${y(p.v)}`).join(" ");
        return (
          <g key={n}>
            {run.length > 1 ? <polygon points={`${x(run[0].i)},${H} ${line} ${x(run.at(-1)!.i)},${H}`} fill="currentColor" opacity={0.1} /> : null}
            <polyline points={line} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          </g>
        );
      })}
      <circle cx={x(lastIndex)} cy={y(values[lastIndex]!)} r={3} fill="currentColor" stroke="var(--color-sd-surface)" strokeWidth={2} />
    </svg>
  );
}
