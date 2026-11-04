// The month and week calendars of releases and changes (Phases 141 and 142): navigation, the
// grid of days with each entry as a bar from its first to its last day, a hover card per bar,
// a list on small screens and a colour legend.
import type { ReactNode } from "react";
import Link from "next/link";
import { DateTime } from "luxon";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, Input, cx } from "@/components/ui";
import { layoutWeek, type BarSegment } from "@/lib/calendar-bars";
import type { CalendarPeriod } from "@/lib/calendar-period";
import { formatDateTime } from "@/lib/time";

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekFrom = (first: number) => [...WEEK.slice(first - 1), ...WEEK.slice(0, first - 1)];
/** The colour of entries with no type. */
export const NO_TYPE_COLOR = "#94a3b8";
/** A bar's fill: the colour, see-through so the text reads in light and dark themes. */
export const tint = (color: string) => `color-mix(in srgb, ${color} 35%, transparent)`;

export type CalendarEntry = {
  key: string;
  href?: string;
  label: string;
  color: string;
  start: Date;
  end: Date;
  /** The hover card. */
  card: ReactNode;
  /** A dashed bar, for entries drawn over the main ones (releases on the change calendar). */
  dashed?: boolean;
};

/** `basePath` with the calendar's own parameters and `keep` (its filters). */
export function calendarHref(basePath: string, period: CalendarPeriod, keep: Record<string, string>, p: Record<string, string> = {}) {
  const q = new URLSearchParams({ ...keep, view: period.view, date: period.anchor.toISODate()!, ...p });
  return `${basePath}?${q.toString()}`;
}

/** Previous, next, the period's title, Today, the month picker and the Week / Month switch. */
export function CalendarNav({ basePath, period, keep, zone }: { basePath: string; period: CalendarPeriod; keep: Record<string, string>; zone: string }) {
  const href = (p: Record<string, string>) => calendarHref(basePath, period, keep, p);
  const unit = period.view === "week" ? "week" : "month";
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Link href={href({ date: period.previous })} className="rounded border border-slate-300 p-1 hover:bg-slate-50" aria-label={`Previous ${unit}`}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
        </Link>
        <Link href={href({ date: period.next })} className="rounded border border-slate-300 p-1 hover:bg-slate-50" aria-label={`Next ${unit}`}>
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
        <h2 className="text-lg font-semibold text-slate-900">{period.title}</h2>
        <Link href={href({ date: DateTime.now().setZone(zone).toISODate()! })} className="text-sm text-indigo-700 hover:underline">
          Today
        </Link>
        {/* Jump to a month, as the reference's month and year picker. */}
        <form action={basePath} className="flex items-center gap-1.5">
          {Object.entries({ ...keep, view: period.view }).map(([k, v]) => (
            <input key={k} type="hidden" name={k} value={v} />
          ))}
          <label htmlFor="calendar-month" className="sr-only">
            Go to month
          </label>
          <Input id="calendar-month" name="date" type="month" defaultValue={period.month.toFormat("yyyy-MM")} className="w-40" />
          <Button type="submit" variant="secondary">
            Go
          </Button>
        </form>
      </div>
      <nav aria-label="Calendar span" className="inline-flex overflow-hidden rounded border border-sd-input text-sm">
        {(["week", "month"] as const).map((v) => (
          <Link
            key={v}
            href={href({ view: v })}
            aria-current={period.view === v ? "page" : undefined}
            className={cx("px-3 py-1", period.view === v ? "bg-indigo-50 font-medium text-indigo-700" : "bg-white text-slate-600 hover:bg-slate-50")}
          >
            {v === "week" ? "Week" : "Month"}
          </Link>
        ))}
      </nav>
    </div>
  );
}

/** The grid (wide screens) and the same entries as a list (small screens). */
export function ScheduleCalendar({ period, zone, first, entries, label, empty }: { period: CalendarPeriod; zone: string; first: number; entries: CalendarEntry[]; label: string; empty: string }) {
  const day = (d: Date) => DateTime.fromJSDate(d, { zone }).toISODate()!;
  const items = entries.map((e) => ({ start: day(e.start), end: day(e.end), data: e }));
  const today = DateTime.now().setZone(zone).toISODate();
  const week = period.view === "week";
  const bar = (s: BarSegment<CalendarEntry>) => {
    const e = s.data;
    const body = (
      <>
        {s.fromBefore ? "« " : ""}
        {e.label}
        {s.toAfter ? " »" : ""}
      </>
    );
    const cls = cx(
      "block truncate border-l-4 px-1.5 text-[0.8rem] text-sd-text focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
      week ? "py-1" : "py-0.5",
      s.fromBefore ? "rounded-l-none" : "rounded-l",
      s.toAfter ? "rounded-r-none" : "rounded-r",
      e.dashed && "border-y border-r border-dashed",
      e.href && "hover:underline",
    );
    const style = {
      borderLeftColor: s.fromBefore ? "transparent" : e.color,
      ...(e.dashed ? { borderTopColor: e.color, borderRightColor: e.color, borderBottomColor: e.color } : {}),
      backgroundColor: tint(e.color),
    };
    return (
      <div key={e.key} className="group relative min-w-0" style={{ gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: s.lane + 2 }}>
        {e.href ? (
          <Link href={e.href} aria-label={e.label} className={cls} style={style}>
            {body}
          </Link>
        ) : (
          <span tabIndex={0} aria-label={e.label} className={cls} style={style}>
            {body}
          </span>
        )}
        <div role="tooltip" className="pointer-events-none absolute left-0 top-full z-20 mt-1 hidden w-72 rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-lg group-focus-within:block group-hover:block">
          {e.card}
        </div>
      </div>
    );
  };
  return (
    <>
      <div className="hidden rounded-lg border border-slate-200 bg-white md:block" role="region" aria-label={`${label}, ${period.title}`}>
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500">
          {(week ? Array.from({ length: 7 }, (_, i) => period.gridStart.plus({ days: i }).toFormat("d ccc")) : weekFrom(first)).map((w) => (
            <div key={w} className="px-2 py-1.5">
              {w}
            </div>
          ))}
        </div>
        {period.weeks.map((w) => {
          const segments = layoutWeek(w.toISODate()!, items);
          const lanes = segments.reduce((n, s) => Math.max(n, s.lane + 1), 0);
          return (
            <div key={w.toISODate()} className="relative border-b border-slate-100 last:border-b-0">
              {/* Day cells behind the bars. */}
              <div className="absolute inset-0 grid grid-cols-7" aria-hidden>
                {Array.from({ length: 7 }, (_, i) => (
                  <div key={i} className={cx("border-r border-slate-100 last:border-r-0", !week && !w.plus({ days: i }).hasSame(period.month, "month") && "bg-slate-50")} />
                ))}
              </div>
              <div className={cx("relative grid grid-cols-7 content-start gap-y-1 pb-2", week ? "min-h-64" : "min-h-24")} style={{ gridTemplateRows: `auto repeat(${Math.max(lanes, 1)}, auto)` }}>
                {week ? (
                  <div className="h-1" style={{ gridColumn: "1 / span 7", gridRow: 1 }} />
                ) : (
                  Array.from({ length: 7 }, (_, i) => {
                    const d = w.plus({ days: i });
                    return (
                      <div key={i} className="px-2 pt-1 text-xs" style={{ gridColumn: i + 1, gridRow: 1 }}>
                        <span className={cx(d.toISODate() === today ? "inline-block rounded bg-indigo-600 px-1.5 text-white" : d.hasSame(period.month, "month") ? "text-slate-700" : "text-slate-400")}>{d.day}</span>
                      </div>
                    );
                  })
                )}
                {segments.map(bar)}
              </div>
            </div>
          );
        })}
      </div>

      <ul className="space-y-2 md:hidden" aria-label={label}>
        {entries.length === 0 ? <li className="text-sm text-slate-500">{empty}</li> : null}
        {entries.map((e) => (
          <li key={e.key} className="rounded-md border-l-4 border-slate-200 bg-white p-2 text-sm" style={{ borderLeftColor: e.color }}>
            <div className="text-xs text-slate-500">
              {formatDateTime(e.start)} – {formatDateTime(e.end)}
            </div>
            {e.href ? (
              <Link href={e.href} className="text-indigo-700 hover:underline">
                {e.label}
              </Link>
            ) : (
              <span>{e.label}</span>
            )}
          </li>
        ))}
      </ul>
      {entries.length ? null : <p className="hidden text-sm text-slate-500 md:block">{empty}</p>}
    </>
  );
}

/** The colours under the calendar, such as the release or change types. */
export function CalendarLegend({ title, label, items }: { title: string; label: string; items: { name: string; color: string | null }[] }) {
  return (
    <ul aria-label={label} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
      <li className="font-medium">{title}</li>
      {items.map((t) => (
        <li key={t.name} className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.color || NO_TYPE_COLOR }} aria-hidden />
          {t.name}
        </li>
      ))}
    </ul>
  );
}

/** The hover card's chip for a type. */
export function TypeChip({ name, color }: { name: string; color: string }) {
  return (
    <span className="rounded px-1.5 py-0.5 text-sd-text" style={{ backgroundColor: tint(color) }}>
      {name}
    </span>
  );
}
