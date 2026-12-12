// Phase 383: the Helpdesk dashboard's key numbers: six cards, each with its value for the period,
// the change against the period before (an arrow and words, never colour alone) and a sparkline.
// A card opens the requests it counts (in the drill-down pop-up first, as other numbers do).
import { ArrowDownRight, ArrowRight, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { cx } from "@/components/ui";
import { db } from "@/lib/db";
import { deltaOf, formatNumber, kpis, lastDays, type Kpi, type KpiPeriod, type KpiRow } from "@/lib/dashboards/kpis";
import { appTimeZone } from "@/lib/time";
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

/** yyyy-mm-dd..yyyy-mm-dd for the request list: the period's first and last day. */
const spanOf = (p: KpiPeriod) => `${p.from.toISODate()}..${p.to.minus({ milliseconds: 1 }).toISODate()}`;

export async function KeyNumbers({ ctx, period: given, periodName = "the 7 days before" }: { ctx: WidgetCtx; period?: KpiPeriod; periodName?: string }) {
  const period = given ?? lastDays(7, ctx.now, appTimeZone());
  const [rows, backlog, overdue] = await Promise.all([
    kpiRows(ctx.scope, period),
    db.request.count({ where: ctx.open }),
    db.request.count({ where: { AND: [ctx.open, ctx.overdue] } }),
  ]);
  const list = kpis(rows, period, ctx.now, { backlog, overdue });
  const span = spanOf(period);
  const hrefOf: Record<Kpi["key"], string> = {
    received: listHref(ctx, { view: "all", created: span }),
    resolved: listHref(ctx, { view: "all", completed: span }),
    backlog: listHref(ctx, { view: "open" }),
    overdue: listHref(ctx, { view: "overdue" }),
    "sla-met": listHref(ctx, { view: "all", completed: span }),
    "resolution-time": listHref(ctx, { view: "all", completed: span }),
  };
  return (
    <section aria-label="Key numbers" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {list.map((k) => (
        <KpiCard key={k.key} kpi={k} href={hrefOf[k.key]} periodName={periodName} bucket={period.bucket} />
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

const TONE = {
  good: "bg-green-50 text-green-700",
  bad: "bg-red-50 text-red-700",
  neutral: "bg-slate-100 text-slate-600",
} as const;

export function KpiCard({ kpi, href, periodName, bucket }: { kpi: Kpi; href: string; periodName: string; bucket: "day" | "week" }) {
  const delta = deltaOf(kpi, periodName);
  const value = formatNumber(kpi.value, kpi.unit);
  const Arrow = delta?.direction === "up" ? ArrowUpRight : delta?.direction === "down" ? ArrowDownRight : ArrowRight;
  return (
    <Link
      href={href}
      data-kpi={kpi.key}
      aria-label={`${kpi.label}: ${value}${delta ? `, ${delta.spoken}` : ""}`}
      className="group flex min-w-0 flex-col rounded-xl bg-white px-4 pb-3 pt-3.5 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop focus-visible:-translate-y-0.5"
    >
      <span className="truncate text-[0.8125rem] font-semibold text-sd-muted" title={HINT[kpi.key]}>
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
      <span className="mt-1 truncate text-[0.6875rem] text-sd-muted">
        {kpi.previous === null ? `Nothing to compare in ${periodName}` : `${formatNumber(kpi.previous, kpi.unit)} in ${periodName}`}
      </span>
    </Link>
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
