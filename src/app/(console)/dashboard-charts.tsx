// Phase 367: the dashboards' building blocks (the widget frame, counters, donut, columns, bars and
// lines), shared by the Helpdesk widgets and the Problems, Changes, Assets and Projects ones.
import Link from "next/link";
import type { ChartKind } from "@/lib/dashboards/look";
import type { DateTime } from "luxon";
import { ChevronDown, CircleCheck, type LucideIcon } from "lucide-react";
import { Card, cx, menuItem } from "@/components/ui";
import type { DashboardKey } from "@/lib/dashboard-layout";

/** Phase 374: the dashboard a widget sits on: a built-in one, or a custom one ("d:<id>"). */
export type FrameTarget = DashboardKey | `d:${string}`;

/** Phase 374: a custom dashboard's editing page. */
export const editDashboardHref = (dashboard: `d:${string}`) => `/dashboard/custom/${dashboard.slice(2)}`;

/** The address of the Customise page for a dashboard (Helpdesk's has no parameter, as before). */
export const customiseHref = (dashboard: DashboardKey = "helpdesk") => (dashboard === "helpdesk" ? "/dashboard/customise" : `/dashboard/customise?dashboard=${dashboard}`);

/** Phase 368: the dashboard in arrange mode. */
export const arrangeHref = (dashboard: DashboardKey = "helpdesk") => (dashboard === "helpdesk" ? "/?arrange=1" : `/?dashboard=${dashboard}&arrange=1`);

export function Frame({ title, action, menu, children, dashboard }: { title: string; action?: React.ReactNode; menu?: React.ReactNode; children: React.ReactNode; dashboard?: FrameTarget }) {
  return (
    <Card className="flex h-full flex-col">
      <div className="flex min-h-14 items-center gap-1 px-5 pt-1">
        <h2 className="text-[1rem] font-extrabold tracking-[-0.01em] text-sd-title">{title}</h2>
        {/* The widget's menu sits after the heading, so the heading's name stays the title alone.
            Keyed by the title, so choosing a period (which changes the title) closes it. */}
        <details key={title} className="relative">
          <summary aria-label={`${title} menu`} title="Widget menu" className="flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-sd-title [&::-webkit-details-marker]:hidden">
            <ChevronDown className="h-4 w-4" aria-hidden />
          </summary>
          <div className="absolute left-0 top-full z-30 mt-1 w-48 rounded-[0.875rem] border border-sd-border bg-white p-1.5 shadow-pop">
            {menu}
            {dashboard?.startsWith("d:") ? (
              <Link href={editDashboardHref(dashboard as `d:${string}`)} className={menuItem}>
                Edit dashboard
              </Link>
            ) : (
              <>
                <Link href={arrangeHref(dashboard as DashboardKey | undefined)} className={menuItem}>
                  Arrange widgets
                </Link>
                <Link href={customiseHref(dashboard as DashboardKey | undefined)} className={menuItem}>
                  Customise
                </Link>
              </>
            )}
          </div>
        </details>
        {action ? <div className="ml-auto">{action}</div> : null}
      </div>
      <div className="max-h-72 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
    </Card>
  );
}

/**
 * A counter: a white card with its icon on a coloured tile, the number and what it counts.
 * Phase 383: the colour moved from the whole card to the icon, so a row of counters reads calmly
 * and a zero recedes. The link is named "<value> <label>", as before.
 */
export function Tile({ label, value, href, from, to, Icon }: { label: string; value: number; href: string; from: string; to: string; Icon: LucideIcon }) {
  return (
    <Link
      href={href}
      aria-label={`${value} ${label}`}
      className="group flex min-w-0 items-center gap-3 rounded-xl bg-white px-3.5 py-3 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop focus-visible:-translate-y-0.5"
    >
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[0.75rem] text-white" style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}>
        <Icon className="h-[1.125rem] w-[1.125rem]" strokeWidth={2.2} />
      </span>
      <span className="min-w-0">
        <span className={cx("block text-[1.5rem] font-extrabold leading-none tracking-[-0.03em]", value ? "text-sd-title" : "text-slate-400")}>{value}</span>
        <span className="mt-1 block text-[0.75rem] font-semibold leading-tight text-sd-muted">{label}</span>
      </span>
    </Link>
  );
}

/**
 * Phase 383: a part of a whole ("77 of 96 open requests are past their target"): the part as the
 * figure, its share, and a thin meter. Both numbers open their lists.
 */
export function Share({ part, whole, partLabel, wholeLabel, sentence, partHref, wholeHref, tone = "indigo" }: { part: number; whole: number; partLabel: string; wholeLabel: string; sentence: string; partHref: string; wholeHref: string; tone?: "indigo" | "red" | "amber" }) {
  const pct = whole ? Math.round((part / whole) * 100) : 0;
  const fill = tone === "red" ? "bg-red-500" : tone === "amber" ? "bg-amber-500" : "bg-indigo-500";
  const track = tone === "red" ? "bg-red-100" : tone === "amber" ? "bg-amber-100" : "bg-indigo-100";
  return (
    <div className="flex h-full flex-col justify-center gap-3 py-2">
      <p className="flex items-baseline gap-2">
        <Link href={partHref} aria-label={`${partLabel}: ${part}`} className="text-[2.5rem] font-extrabold leading-none tracking-[-0.03em] text-sd-title hover:text-indigo-700 hover:underline">
          {part}
        </Link>
        <span className="text-[0.9375rem] font-semibold text-sd-muted">
          of{" "}
          <Link href={wholeHref} aria-label={`${wholeLabel}: ${whole}`} className="text-sd-text hover:text-indigo-700 hover:underline">
            {whole}
          </Link>{" "}
          {wholeLabel.toLowerCase()}
        </span>
        <span className="ml-auto text-[1.125rem] font-bold text-sd-text">{pct}%</span>
      </p>
      <span className={cx("block h-2 overflow-hidden rounded-full", track)} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`${partLabel}, share of ${wholeLabel.toLowerCase()}`}>
        <span className={cx("block h-2 rounded-full", fill)} style={{ width: `${pct}%` }} />
      </span>
      <p className="text-[0.8125rem] text-sd-muted">{sentence}</p>
    </div>
  );
}

/** Phase 383: a quiet line for a widget with nothing to show, instead of an empty chart. */
export function AllClear({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2.5 text-[0.8125rem] font-medium text-green-800">
      <CircleCheck className="h-4 w-4 shrink-0" aria-hidden />
      {children}
    </p>
  );
}

/**
 * The categorical colours for the donut, in a fixed order: the dataviz reference palette,
 * checked with its validator, with its own steps on the dark surface.
 */
export const VIZ_LIGHT = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"];
export const VIZ_DARK = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#008300", "#9085e9", "#e66767"];
const vizVars = (hexes: string[]) => hexes.map((h, i) => `--viz-${i + 1}:${h}`).join(";");
/** The card's own colour, for the ring that keeps overlapping marks apart. */
const RING_LIGHT = "--viz-ring:#fff";
const RING_DARK = "--viz-ring:oklch(21% 0.02 292)";
export const VIZ_CSS = `.viz-cat{${vizVars(VIZ_LIGHT)};${RING_LIGHT}}:root[data-theme=dark] .viz-cat,[data-wall-theme=dark] .viz-cat{${vizVars(VIZ_DARK)};${RING_DARK}}@media (prefers-color-scheme:dark){:root[data-theme=system] .viz-cat{${vizVars(VIZ_DARK)};${RING_DARK}}}`;

/** A donut with its legend underneath; each legend entry can link to the matching list. */
/**
 * Phase 378: a count by category as the chart asked for: a donut or bars, each part opening its
 * records. `fallback` is the widget's own chart; `as` the one a custom dashboard chose for it.
 */
export function Chart({ as, fallback, label, rows, href }: { as?: ChartKind; fallback: ChartKind; label: string; rows: { key: string; label: string; value: number }[]; href?: (key: string) => string }) {
  return (as ?? fallback) === "donut" ? <Donut label={label} rows={rows} href={href} /> : <Bars label={label} rows={rows} href={href} />;
}

export function Donut({ rows: all, label, href }: { rows: { key: string; label: string; value: number }[]; label: string; href?: (key: string) => string }) {
  const total = all.reduce((a, r) => a + r.value, 0);
  if (!total) return <p className="text-[0.8125rem] text-sd-muted">Nothing open.</p>;
  // Eight colours at most: anything past the seventh slice is folded into "Other".
  const rows = all.length > 8 ? [...all.slice(0, 7), { key: "other", label: "Other", value: all.slice(7).reduce((a, r) => a + r.value, 0) }] : all;
  const r = 44;
  const c = 2 * Math.PI * r;
  // Each slice starts where the previous one ended.
  const slices = rows.reduce<{ key: string; label: string; value: number; frac: number; start: number }[]>((acc, row) => {
    const start = acc.length ? acc[acc.length - 1].start + acc[acc.length - 1].frac : 0;
    return [...acc, { ...row, frac: row.value / total, start }];
  }, []);
  return (
    <div className="viz-cat flex flex-col items-center gap-3">
      <style>{VIZ_CSS}</style>
      <svg viewBox="0 0 120 120" className="h-36 w-36 shrink-0" role="img" aria-label={label}>
        {slices.map((s, i) => {
          const ring = (
            <circle cx="60" cy="60" r={r} fill="none" stroke={`var(--viz-${i + 1})`} strokeWidth="18" strokeDasharray={`${s.frac * c} ${c - s.frac * c}`} strokeDashoffset={-s.start * c} transform="rotate(-90 60 60)">
              <title>{`${s.label}: ${s.value}`}</title>
            </circle>
          );
          // Phase 367: a slice opens the records behind it, like its legend entry ("Other" has no list).
          return href && s.key !== "other" ? (
            <Link key={s.key} href={href(s.key)} aria-label={`${s.label}: ${s.value}`} className="cursor-pointer hover:opacity-80 focus-visible:opacity-80">
              {ring}
            </Link>
          ) : (
            <g key={s.key}>{ring}</g>
          );
        })}
        <text x="60" y="64" textAnchor="middle" className="fill-sd-title text-[1.2rem] font-semibold">
          {total}
        </text>
      </svg>
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[0.8rem] text-sd-text">
        {rows.map((row, i) => (
          <li key={row.key} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: `var(--viz-${i + 1})` }} aria-hidden />
            {href && row.key !== "other" ? (
              <Link href={href(row.key)} className="hover:underline">
                {row.label}
              </Link>
            ) : (
              row.label
            )}
            <span className="tabular-nums text-sd-muted">{row.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Vertical columns with the value over each one, as the reference's charts show them. One
 * series, so one colour: the widget's title names it.
 */
export function Columns({ label, rows, tone, href }: { label: string; rows: { key: string; label: string; value: number; title: string }[]; tone: "indigo" | "red"; href?: (key: string) => string }) {
  const W = 520;
  const H = 210;
  const left = 30;
  const top = 20;
  const bottom = 28;
  const plotW = W - left - 8;
  const plotH = H - top - bottom;
  const base = top + plotH;
  const max = Math.max(1, ...rows.map((r) => r.value));
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  const step = plotW / Math.max(1, rows.length);
  const bw = Math.min(24, Math.max(6, step * 0.45));
  // Labels are thinned so they never overlap, and long names are shortened.
  const every = Math.ceil(rows.length / 8);
  const clip = (t: string) => (t.length > 14 ? `${t.slice(0, 13)}…` : t);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
      {ticks.map((t) => {
        const y = base - (t / max) * plotH;
        return (
          <g key={t}>
            <line x1={left} x2={W - 8} y1={y} y2={y} className="stroke-sd-border" strokeWidth={1} />
            <text x={left - 6} y={y + 4} textAnchor="end" className="fill-sd-muted text-[0.6667rem] tabular-nums">
              {t}
            </text>
          </g>
        );
      })}
      {rows.map((r, i) => {
        const h = (r.value / max) * plotH;
        const mid = left + i * step + step / 2;
        const x = mid - bw / 2;
        const column = (
          <>
            <title>{r.title}</title>
            {/* A wider invisible target, so short columns are easy to hover. */}
            <rect x={left + i * step} y={top} width={step} height={plotH} fill="transparent" />
            {h >= 4 ? (
              // Rounded at the top only, anchored at the baseline.
              <path d={`M${x},${base} v${-(h - 4)} a4,4 0 0 1 4,-4 h${bw - 8} a4,4 0 0 1 4,4 v${h - 4} z`} className={tone === "red" ? "fill-red-500" : "fill-indigo-500"} />
            ) : h > 0 ? (
              <rect x={x} y={base - h} width={bw} height={h} className={tone === "red" ? "fill-red-500" : "fill-indigo-500"} />
            ) : null}
            <text x={mid} y={base - h - 5} textAnchor="middle" className="fill-sd-text text-[0.7333rem] tabular-nums">
              {r.value}
            </text>
            {i % every === 0 ? (
              <text x={mid} y={H - 9} textAnchor="middle" className="fill-sd-muted text-[0.7333rem]">
                {clip(r.label)}
              </text>
            ) : null}
          </>
        );
        // Phase 367: a column opens the records behind it.
        return href ? (
          <Link key={r.key} href={href(r.key)} aria-label={r.title} className="cursor-pointer hover:opacity-80 focus-visible:opacity-80">
            {column}
          </Link>
        ) : (
          <g key={r.key}>{column}</g>
        );
      })}
    </svg>
  );
}

export function Bars({ label, rows, href }: { label: string; rows: { key: string; label: string; value: number }[]; href?: (key: string) => string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.some((r) => r.value)) return <p className="text-sm text-slate-500">Nothing to show.</p>;
  return (
    <ul className="space-y-2" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} className="grid grid-cols-[7rem_1fr_2.5rem] items-center gap-3 text-sm" title={`${r.label}: ${r.value}`}>
          {href ? (
            <Link href={href(r.key)} className="truncate text-slate-700 hover:underline">
              {r.label}
            </Link>
          ) : (
            <span className="truncate text-slate-700">{r.label}</span>
          )}
          <span className="h-2 overflow-hidden rounded-full bg-slate-100">
            <span className="block h-2 rounded-full bg-indigo-500" style={{ width: `${(r.value / max) * 100}%` }} />
          </span>
          <span className="text-right tabular-nums text-slate-700">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Lines over days, one per series, with a dot on every day and the day's values on hover. The
 * colours follow the categorical order; the legend names each series with its total.
 */
export function Lines({
  label,
  days,
  series,
  href,
}: {
  label: string;
  days: DateTime[];
  series: { key: string; label: string; values: number[] }[];
  /** Phase 371: the list a point opens, by series and day (yyyy-mm-dd). */
  href?: (series: string, day: string) => string;
}) {
  const W = 520;
  const H = 210;
  const left = 30;
  const top = 14;
  const bottom = 28;
  const plotW = W - left - 14;
  const plotH = H - top - bottom;
  const base = top + plotH;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  const step = days.length > 1 ? plotW / (days.length - 1) : 0;
  const x = (i: number) => left + (days.length > 1 ? i * step : plotW / 2);
  const y = (v: number) => base - (v / max) * plotH;
  const every = Math.ceil(days.length / 8);
  const dayLabel = (d: DateTime) => (days.length <= 7 ? d.toFormat("ccc") : d.toFormat("d LLL"));
  const slot = days.length > 1 ? step : plotW;
  return (
    <div className="viz-cat">
      <style>{VIZ_CSS}</style>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={left} x2={W - 8} y1={y(t)} y2={y(t)} className="stroke-sd-border" strokeWidth={1} />
            <text x={left - 6} y={y(t) + 4} textAnchor="end" className="fill-sd-muted text-[0.6667rem] tabular-nums">
              {t}
            </text>
          </g>
        ))}
        {days.map((d, i) => (
          <g key={d.toISODate()}>
            {/* A full-height target per day, under the dots: hovering anywhere over the day shows all its values. */}
            <rect x={x(i) - slot / 2} y={top} width={slot} height={plotH} fill="transparent">
              <title>{`${d.toFormat("cccc d LLL")}: ${series.map((s) => `${s.label} ${s.values[i]}`).join(", ")}`}</title>
            </rect>
            {i % every === 0 ? (
              <text x={x(i)} y={H - 9} textAnchor="middle" className="fill-sd-muted text-[0.7333rem]">
                {dayLabel(d)}
              </text>
            ) : null}
          </g>
        ))}
        {series.map((s, si) => (
          <g key={s.key}>
            <polyline points={s.values.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={`var(--viz-${si + 1})`} strokeWidth={2} strokeLinejoin="round" />
            {s.values.map((v, i) => {
              // A ring in the card colour keeps overlapping dots apart.
              const dot = <circle cx={x(i)} cy={y(v)} r={4} fill={`var(--viz-${si + 1})`} stroke="var(--viz-ring)" strokeWidth={2} />;
              return href ? (
                <Link key={i} href={href(s.key, days[i].toISODate()!)} aria-label={`${days[i].toFormat("cccc d LLL")}: ${v} ${s.label.toLowerCase()}`} className="cursor-pointer hover:opacity-80 focus-visible:opacity-80">
                  {dot}
                </Link>
              ) : (
                <g key={i}>{dot}</g>
              );
            })}
          </g>
        ))}
      </svg>
      <ul className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[0.8rem] text-sd-text">
        {series.map((s, si) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ backgroundColor: `var(--viz-${si + 1})` }} aria-hidden />
            {s.label}
            <span className="tabular-nums text-sd-muted">({s.values.reduce((a, v) => a + v, 0)})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

