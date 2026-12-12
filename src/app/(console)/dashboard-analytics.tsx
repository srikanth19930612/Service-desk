// Phase 384: the Helpdesk analytics widgets: incoming requests with a forecast, when requests miss
// their target (a weekday-by-hour heatmap), the open backlog by age, and each technician's
// workload against the team's average. Every query keeps to the viewer's request scope and the
// dashboard's site and group (ctx.scope / ctx.open); the arithmetic is in lib/dashboards/analytics.
import Link from "next/link";
import { DateTime } from "luxon";
import { cx, menuItem } from "@/components/ui";
import { db } from "@/lib/db";
import { ageBuckets, dailyCounts, FORECAST_WEEKS, forecastWeekdays, heatmapCells, missedShare, stepOf, WEEKDAYS, workloadRows } from "@/lib/dashboards/analytics";
import { appTimeZone } from "@/lib/time";
import { AllClear, Frame } from "./dashboard-charts";
import { dashboardHref, listHref, type WidgetCtx } from "./dashboard-widgets";

/**
 * A one-hue sequential ramp (the dataviz reference's blue), light to dark on a light card. On a
 * dark card the steps run the other way, so "near nothing" still recedes toward the surface.
 */
const SEQ_LIGHT = ["#eef5fe", "#cce3fd", "#9dc8f7", "#6aabf1", "#338ced", "#2370cd", "#1757ac", "#0e3d7e"];
const SEQ_DARK = ["#26232f", "#0e3d7e", "#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"];
const seqVars = (hexes: string[]) => hexes.map((h, i) => `--seq-${i}:${h}`).join(";");
export const SEQ_CSS = `.viz-seq{${seqVars(SEQ_LIGHT)}}:root[data-theme=dark] .viz-seq,[data-wall-theme=dark] .viz-seq{${seqVars(SEQ_DARK)}}@media (prefers-color-scheme:dark){:root[data-theme=system] .viz-seq{${seqVars(SEQ_DARK)}}}`;
const STEPS = SEQ_LIGHT.length;

const ZONE = () => appTimeZone();
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// ---------------------------------------------------------------- Forecast

export async function Forecast({ ctx }: { ctx: WidgetCtx }) {
  const title = "Incoming requests and the next 7 days";
  const today = DateTime.fromJSDate(ctx.now, { zone: ZONE() }).startOf("day");
  const from = today.minus({ weeks: FORECAST_WEEKS });
  const rows = await db.request.findMany({ where: { AND: [ctx.scope, { createdAt: { gte: from.toJSDate(), lt: ctx.now } }] }, select: { createdAt: true } });
  const counts = dailyCounts(
    rows.map((r) => r.createdAt),
    from,
    FORECAST_WEEKS * 7 + 1,
  );
  const history = counts.slice(0, FORECAST_WEEKS * 7);
  const sofar = counts[FORECAST_WEEKS * 7];
  // From today: today's forecast sits beside what has come in so far.
  const ahead = forecastWeekdays(history, today, 8);
  const past = history.slice(-14).map((v, i) => ({ day: today.minus({ days: 14 - i }), value: v }));
  const total = Math.round(ahead.slice(1).reduce((a, d) => a + d.expected, 0));
  const busiest = ahead.slice(1).reduce((a, d) => (d.expected > a.expected ? d : a), ahead[1]);

  const W = 520;
  const H = 200;
  const left = 30;
  const top = 16;
  const bottom = 28;
  const plotW = W - left - 8;
  const plotH = H - top - bottom;
  const base = top + plotH;
  const slots = past.length + ahead.length;
  const step = plotW / slots;
  const bw = Math.min(16, step * 0.6);
  const max = Math.max(1, ...past.map((p) => p.value), ...ahead.map((a) => a.high), sofar);
  const y = (v: number) => base - (v / max) * plotH;
  const mid = (i: number) => left + i * step + step / 2;
  const column = (i: number, v: number, cls: string) => {
    const h = (v / max) * plotH;
    const x = mid(i) - bw / 2;
    return h >= 4 ? <path d={`M${x},${base} v${-(h - 3)} a3,3 0 0 1 3,-3 h${bw - 6} a3,3 0 0 1 3,3 v${h - 3} z`} className={cls} /> : h > 0 ? <rect x={x} y={base - h} width={bw} height={h} className={cls} /> : null;
  };
  return (
    <Frame dashboard={ctx.dashboard} title={title}>
      <p className="mb-2 text-[0.8125rem] text-sd-text">
        About <strong className="font-bold text-sd-title">{total}</strong> {total === 1 ? "request" : "requests"} expected in the next 7 days; the busiest is likely {busiest.day.toFormat("cccc")} (about {Math.round(busiest.expected)}).
      </p>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Requests received per day over the last 14 days, today so far (${sofar}), and the forecast for the next 7 days: ${ahead.slice(1).map((a) => `${a.day.toFormat("ccc")} about ${a.expected}`).join(", ")}`}>
        {[0, Math.round(max / 2), max].map((t) => (
          <g key={t}>
            <line x1={left} x2={W - 8} y1={y(t)} y2={y(t)} className="stroke-sd-border" strokeWidth={1} />
            <text x={left - 6} y={y(t) + 4} textAnchor="end" className="fill-sd-muted text-[0.6667rem] tabular-nums">
              {t}
            </text>
          </g>
        ))}
        {/* Today: where the forecast starts. */}
        <line x1={mid(past.length) - step / 2} x2={mid(past.length) - step / 2} y1={top - 6} y2={base} className="stroke-slate-400" strokeWidth={1.5} strokeDasharray="6 4" />
        <text x={mid(past.length) - step / 2 + 4} y={top + 2} className="fill-sd-muted text-[0.6667rem]">
          Today
        </text>
        {past.map((p, i) => (
          <Link key={p.day.toISODate()} href={listHref(ctx, { view: "all", created: p.day.toISODate()! })} aria-label={`${p.day.toFormat("cccc d LLL")}: ${p.value} received`}>
            <title>{`${p.day.toFormat("cccc d LLL")}: ${p.value} received`}</title>
            <rect x={left + i * step} y={top} width={step} height={plotH} fill="transparent" />
            {column(i, p.value, "fill-indigo-500")}
          </Link>
        ))}
        {ahead.map((a, j) => {
          const i = past.length + j;
          return (
            <g key={a.day.toISODate()}>
              <title>{`${a.day.toFormat("cccc d LLL")}: about ${a.expected} expected (between ${a.low} and ${a.high} on the same weekday of the last ${FORECAST_WEEKS} weeks)${j === 0 ? `; ${sofar} so far` : ""}`}</title>
              <rect x={left + i * step} y={top} width={step} height={plotH} fill="transparent" />
              {column(i, a.expected, "fill-indigo-200")}
              {j === 0 ? column(i, sofar, "fill-indigo-500") : null}
              {/* The range of the four weeks it averages. */}
              <line x1={mid(i)} x2={mid(i)} y1={y(a.low)} y2={y(a.high)} className="stroke-slate-500" strokeWidth={1.5} />
              <line x1={mid(i) - 3} x2={mid(i) + 3} y1={y(a.high)} y2={y(a.high)} className="stroke-slate-500" strokeWidth={1.5} />
              <line x1={mid(i) - 3} x2={mid(i) + 3} y1={y(a.low)} y2={y(a.low)} className="stroke-slate-500" strokeWidth={1.5} />
            </g>
          );
        })}
        {[...past.map((p) => p.day), ...ahead.map((a) => a.day)].map((d, i) =>
          i % 3 === 0 ? (
            <text key={d.toISODate()} x={mid(i)} y={H - 9} textAnchor="middle" className="fill-sd-muted text-[0.7333rem]">
              {d.toFormat("d LLL")}
            </text>
          ) : null,
        )}
      </svg>
      <ul className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[0.75rem] text-sd-muted">
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-indigo-500" aria-hidden />
          Received
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-indigo-200" aria-hidden />
          Expected: the average of the same weekday over the last {FORECAST_WEEKS} weeks
        </li>
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-px bg-slate-500" aria-hidden />
          Their lowest to highest
        </li>
      </ul>
    </Frame>
  );
}

// ---------------------------------------------------------------- Heatmap

export async function Heatmap({ ctx }: { ctx: WidgetCtx }) {
  const mode = ctx.heat;
  const title = mode === "missed" ? "When requests miss their target (30 days)" : "When requests come in (30 days)";
  const from = DateTime.fromJSDate(ctx.now, { zone: ZONE() }).startOf("day").minus({ days: 29 });
  const rows = await db.request.findMany({
    where: { AND: [ctx.scope, { createdAt: { gte: from.toJSDate(), lt: ctx.now } }] },
    select: { createdAt: true, resolvedAt: true, closedAt: true, resolutionDueAt: true },
  });
  const cells = heatmapCells(
    rows.map((r) => ({ createdAt: r.createdAt, doneAt: r.resolvedAt ?? r.closedAt, dueAt: r.resolutionDueAt })),
    ZONE(),
    ctx.now,
  );
  const valueOf = (c: (typeof cells)[number]) => (mode === "missed" ? missedShare(c) : c.raised);
  const values = cells.map(valueOf).filter((v): v is number => v !== null);
  const max = Math.max(0, ...values);
  const worst = cells.reduce<(typeof cells)[number] | null>((a, c) => (valueOf(c) !== null && (a === null || valueOf(c)! > valueOf(a)!) ? c : a), null);
  const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;
  const describe = (c: (typeof cells)[number]) => `${DAY_NAMES[c.weekday - 1]} ${hourLabel(c.hour)}–${hourLabel((c.hour + 1) % 24)}: ${c.raised} raised, ${c.missed} missed their target${c.raised ? ` (${Math.round((c.missed / c.raised) * 100)}%)` : ""}`;
  const menu = (
    <>
      <Link href={dashboardHref(ctx, {})} aria-current={mode === "missed" ? "true" : undefined} className={cx(menuItem, mode === "missed" && "font-semibold text-indigo-700")}>
        Missed target
      </Link>
      <Link href={dashboardHref(ctx, { heat: "raised" })} aria-current={mode === "raised" ? "true" : undefined} className={cx(menuItem, mode === "raised" && "font-semibold text-indigo-700")}>
        Requests raised
      </Link>
    </>
  );
  const W = 520;
  const left = 34;
  const top = 18;
  const cw = (W - left - 4) / 24;
  const ch = 18;
  const H = top + ch * 7 + 4;
  return (
    <Frame dashboard={ctx.dashboard} title={title} menu={menu}>
      {!rows.length ? (
        <AllClear>No requests raised in the last 30 days.</AllClear>
      ) : (
        <div className="viz-seq">
          <style>{SEQ_CSS}</style>
          <p className="mb-2 text-[0.8125rem] text-sd-text">
            {worst && valueOf(worst)
              ? mode === "missed"
                ? `Most often missed: ${DAY_NAMES[worst.weekday - 1]}s around ${hourLabel(worst.hour)}, ${Math.round(valueOf(worst)! * 100)}% of ${worst.raised} raised then.`
                : `Busiest: ${DAY_NAMES[worst.weekday - 1]}s around ${hourLabel(worst.hour)}, ${worst.raised} raised in 30 days.`
              : "No request raised in the last 30 days has missed its target."}
          </p>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`${title}, by weekday and hour.`}>
            {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
              <text key={h} x={left + h * cw + cw / 2} y={top - 6} textAnchor="middle" className="fill-sd-muted text-[0.6667rem] tabular-nums">
                {String(h).padStart(2, "0")}
              </text>
            ))}
            {WEEKDAYS.map((wd, r) => (
              <text key={wd} x={left - 6} y={top + r * ch + ch / 2 + 4} textAnchor="end" className="fill-sd-muted text-[0.6667rem]">
                {DAY_NAMES[wd - 1].slice(0, 3)}
              </text>
            ))}
            {cells.map((c) => {
              const v = valueOf(c);
              const x = left + c.hour * cw;
              const yy = top + (c.weekday - 1) * ch;
              return (
                <g key={`${c.weekday}-${c.hour}`}>
                  <title>{describe(c)}</title>
                  {v === null ? (
                    <rect x={x + 1} y={yy + 1} width={cw - 2} height={ch - 2} rx={3} fill="none" className="stroke-sd-border" strokeWidth={1} />
                  ) : (
                    <rect x={x + 1} y={yy + 1} width={cw - 2} height={ch - 2} rx={3} fill={`var(--seq-${stepOf(v, max, STEPS)})`} />
                  )}
                </g>
              );
            })}
          </svg>
          <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[0.75rem] text-sd-muted">
            <span className="flex items-center gap-1.5">
              {mode === "missed" ? "0%" : "0"}
              <span className="flex" aria-hidden>
                {SEQ_LIGHT.map((_, i) => (
                  <span key={i} className="inline-block h-2.5 w-3" style={{ background: `var(--seq-${i})` }} />
                ))}
              </span>
              {mode === "missed" ? `${Math.round(max * 100)}% missed` : `${max} raised`}
            </span>
            {mode === "missed" ? (
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-3 rounded-sm border border-sd-border" aria-hidden />
                Fewer than 3 raised
              </span>
            ) : null}
          </div>
        </div>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- Backlog by age

export async function Ageing({ ctx }: { ctx: WidgetCtx }) {
  const title = "Open requests by age";
  const today = DateTime.fromJSDate(ctx.now, { zone: ZONE() });
  const rows = await db.request.findMany({ where: ctx.open, select: { createdAt: true } });
  const buckets = ageBuckets(
    rows.map((r) => r.createdAt),
    today,
  );
  const total = buckets.reduce((a, b) => a + b.value, 0);
  const max = Math.max(1, ...buckets.map((b) => b.value));
  const old = buckets.filter((b) => b.key === "2-4w" || b.key === "older").reduce((a, b) => a + b.value, 0);
  return (
    <Frame dashboard={ctx.dashboard} title={title}>
      {!total ? (
        <AllClear>No open requests.</AllClear>
      ) : (
        <div className="viz-seq">
          <style>{SEQ_CSS}</style>
          <p className="mb-3 text-[0.8125rem] text-sd-text">
            <strong className="font-bold text-sd-title">{old}</strong> of {total} open requests are two weeks old or more.
          </p>
          <ul className="space-y-2" aria-label="Open requests by how long ago they were raised">
            {buckets.map((b, i) => (
              <li key={b.key} className="grid grid-cols-[8.5rem_1fr_2.5rem] items-center gap-3 text-sm">
                <span className="truncate text-sd-text">{b.label}</span>
                <span className="h-3 overflow-hidden rounded-full bg-slate-100">
                  {/* Older is darker: one hue, stepping with age. */}
                  <span className="block h-3 rounded-full" style={{ width: `${(b.value / max) * 100}%`, background: `var(--seq-${Math.min(STEPS - 1, 2 + i)})` }} />
                </span>
                <Link href={listHref(ctx, { view: "open", created: `${b.from ?? "2000-01-01"}..${b.to}` })} aria-label={`Open, raised ${b.key === "today" ? "today" : b.key === "older" ? "4 weeks ago or more" : `${b.label} ago`}: ${b.value}`} className="text-right tabular-nums text-sd-text hover:text-indigo-700 hover:underline">
                  {b.value}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- Workload

export async function Workload({ ctx }: { ctx: WidgetCtx }) {
  const title = "Technician workload";
  // Overdue as every other number on the dashboard counts it (ctx.overdue), so a technician's
  // red part and the Overdue card agree.
  const [rows, overdueIds] = await Promise.all([
    db.request.findMany({ where: ctx.open, select: { id: true, technicianId: true, technician: { select: { name: true } }, createdAt: true } }),
    db.request.findMany({ where: { AND: [ctx.open, ctx.overdue] }, select: { id: true } }),
  ]);
  const late = new Set(overdueIds.map((r) => r.id));
  const { rows: load, average } = workloadRows(
    rows.map((r) => ({ technicianId: r.technicianId, name: r.technician?.name ?? null, createdAt: r.createdAt, overdue: late.has(r.id) })),
    ctx.now,
  );
  const shown = load.slice(0, 8);
  const max = Math.max(1, ...shown.map((r) => r.open));
  return (
    <Frame dashboard={ctx.dashboard} title={title}>
      {!load.length ? (
        <AllClear>No open requests.</AllClear>
      ) : (
        <>
          <p className="mb-3 text-[0.8125rem] text-sd-text">
            On average <strong className="font-bold text-sd-title">{average}</strong> open requests per technician; the dashed line marks it.
          </p>
          <ul className="space-y-2.5" aria-label="Open requests per technician, overdue first">
            {shown.map((r) => {
              // The open requests the number counts.
              const href = listHref(ctx, { view: "open", technician: r.id ?? "none" });
              const heavy = r.id !== null && r.ratio >= 1.5;
              return (
                <li key={r.id ?? "none"} className="grid grid-cols-[7.5rem_1fr_auto] items-center gap-3 text-sm">
                  <Link href={href} className="truncate text-sd-text hover:text-indigo-700 hover:underline">
                    {r.name}
                  </Link>
                  <span className="relative block h-3">
                    <span className="absolute inset-y-0 left-0 flex gap-[2px]" style={{ width: `${(r.open / max) * 100}%` }}>
                      {r.overdue ? <span className="h-3 rounded-l-full bg-red-500" style={{ width: `${(r.overdue / r.open) * 100}%` }} /> : null}
                      {r.open > r.overdue ? <span className={cx("h-3 flex-1 bg-indigo-500", r.overdue ? "rounded-r-full" : "rounded-full")} /> : null}
                    </span>
                    {average ? <span aria-hidden className="absolute -inset-y-1 w-0 border-l-[1.5px] border-dashed border-slate-500" style={{ left: `${(average / max) * 100}%` }} /> : null}
                  </span>
                  <span className="flex items-center justify-end gap-2 whitespace-nowrap">
                    {heavy ? (
                      <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[0.6875rem] font-bold text-amber-900" title={`${r.ratio} times the team's average open load`}>
                        {r.ratio}× average
                      </span>
                    ) : null}
                    <Link href={href} aria-label={`${r.name}: ${r.open} open, ${r.overdue} overdue, oldest ${r.oldestDays} days`} className="tabular-nums text-sd-text hover:text-indigo-700 hover:underline">
                      {r.open}
                    </Link>
                  </span>
                </li>
              );
            })}
          </ul>
          <ul className="mt-3 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[0.75rem] text-sd-muted">
            <li className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-red-500" aria-hidden />
              Overdue
            </li>
            <li className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-sm bg-indigo-500" aria-hidden />
              Other open
            </li>
          </ul>
        </>
      )}
    </Frame>
  );
}

