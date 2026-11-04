import Link from "next/link";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { CalendarDays, ChevronLeft, ChevronRight, List } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { Button, Input, PageHeader, Select, cx } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { layoutWeek, type BarSegment } from "@/lib/calendar-bars";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { getSetting } from "@/lib/settings";
import { formatDateTime, viewerTimeZone } from "@/lib/time";

// Phase 141: the reference's release calendar. Each scheduled release is a bar from its
// scheduled start to its scheduled end, in its release type's colour, by month or by week.
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const weekFrom = (first: number) => [...WEEK.slice(first - 1), ...WEEK.slice(0, first - 1)];
const NO_TYPE = "#94a3b8";
/** A bar's fill: the type's colour, see-through so the text reads in light and dark themes. */
const tint = (color: string) => `color-mix(in srgb, ${color} 35%, transparent)`;

type Bar = {
  id: string;
  ref: string;
  number: number;
  title: string;
  color: string;
  type: string;
  status: string;
  stage: string;
  template: string | null;
  start: Date;
  end: Date;
  createdAt: Date;
};

export default async function ReleaseCalendarPage({ searchParams }: PageProps<"/releases/calendar">) {
  const user = await requireUser();
  const scope = releaseWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const zone = viewerTimeZone();
  const view = sp.view === "week" ? "week" : "month";
  const asked = typeof sp.date === "string" && /^\d{4}-\d{2}(-\d{2})?$/.test(sp.date) ? DateTime.fromISO(sp.date, { zone }) : null;
  const anchor = (asked?.isValid ? asked : DateTime.now().setZone(zone)).startOf("day");
  const siteId = typeof sp.site === "string" ? sp.site : "";
  const service = typeof sp.service === "string" ? sp.service.trim().slice(0, 100) : "";

  // Whole weeks from the instance's first day of the week: the month's, or the anchor's week.
  const first = await firstWeekday();
  const weekStartOf = (d: DateTime) => d.minus({ days: (d.weekday - first + 7) % 7 });
  const month = anchor.startOf("month");
  const gridStart = view === "week" ? weekStartOf(anchor) : weekStartOf(month);
  const gridEnd = view === "week" ? gridStart.plus({ days: 7 }) : weekStartOf(month.endOf("month").startOf("day")).plus({ days: 7 });
  const weeks: DateTime[] = [];
  for (let w = gridStart; w < gridEnd; w = w.plus({ days: 7 })) weeks.push(w);

  const filters: Prisma.ReleaseWhereInput[] = [
    scope,
    { isDeleted: false },
    // A release with only one of the two dates is drawn on that day.
    { OR: [{ scheduledStart: { not: null } }, { scheduledEnd: { not: null } }] },
    {
      OR: [
        { scheduledStart: { lt: gridEnd.toJSDate() }, scheduledEnd: { gte: gridStart.toJSDate() } },
        { scheduledStart: null, scheduledEnd: { gte: gridStart.toJSDate(), lt: gridEnd.toJSDate() } },
        { scheduledEnd: null, scheduledStart: { gte: gridStart.toJSDate(), lt: gridEnd.toJSDate() } },
      ],
    },
  ];
  if (siteId) filters.push({ siteId });
  if (service) filters.push({ servicesAffected: { contains: service, mode: "insensitive" } });
  const [releases, types, sites, itsm] = await Promise.all([
    db.release.findMany({
      where: { AND: filters },
      orderBy: [{ scheduledStart: "asc" }, { number: "asc" }],
      take: 500,
      include: { type: { select: { name: true, color: true } }, status: { select: { name: true } }, template: { select: { name: true } } },
    }),
    db.releaseType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true, color: true } }),
    db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getSetting("itsm"),
  ]);
  const bars: Bar[] = releases.map((r) => ({
    id: r.id,
    ref: `${itsm.releasePrefix}${r.number}`,
    number: r.number,
    title: r.title,
    color: r.type?.color || NO_TYPE,
    type: r.type?.name ?? "N/A",
    status: r.status.name,
    stage: RELEASE_STAGE_LABEL[r.stage] ?? r.stage,
    template: r.template?.name ?? null,
    start: (r.scheduledStart ?? r.scheduledEnd)!,
    end: (r.scheduledEnd ?? r.scheduledStart)!,
    createdAt: r.createdAt,
  }));
  const day = (d: Date) => DateTime.fromJSDate(d, { zone }).toISODate()!;
  const items = bars.map((b) => ({ start: day(b.start), end: day(b.end), data: b }));
  const today = DateTime.now().setZone(zone).toISODate();

  const qs = (p: Record<string, string>) => {
    const q = new URLSearchParams({ view, date: anchor.toISODate()!, ...(siteId ? { site: siteId } : {}), ...(service ? { service } : {}), ...p });
    return `/releases/calendar?${q.toString()}`;
  };
  const step = view === "week" ? { weeks: 1 } : { months: 1 };
  const title = view === "week" ? `${gridStart.toFormat("d LLLL yyyy")} – ${gridStart.plus({ days: 6 }).toFormat("d LLLL yyyy")}` : month.toFormat("LLLL yyyy");

  const barLink = (s: BarSegment<Bar>, tall: boolean) => (
    <div key={s.data.id} className="group relative min-w-0" style={{ gridColumn: `${s.col + 1} / span ${s.span}`, gridRow: s.lane + 2 }}>
      <Link
        href={`/releases/${s.data.number}`}
        aria-label={`${s.data.ref} ${s.data.title}`}
        className={cx(
          "block truncate border-l-4 px-1.5 text-[0.8rem] text-sd-text hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500",
          tall ? "py-1" : "py-0.5",
          s.fromBefore ? "rounded-l-none" : "rounded-l",
          s.toAfter ? "rounded-r-none" : "rounded-r",
        )}
        style={{ borderLeftColor: s.fromBefore ? "transparent" : s.data.color, backgroundColor: tint(s.data.color) }}
      >
        {s.fromBefore ? "« " : ""}
        {s.data.ref} {s.data.title}
        {s.toAfter ? " »" : ""}
      </Link>
      {/* The reference's hover card: what the release is and when it runs. */}
      <div role="tooltip" className="pointer-events-none absolute left-0 top-full z-20 mt-1 hidden w-72 rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-700 shadow-lg group-focus-within:block group-hover:block">
        <div className="text-slate-500">
          {s.data.template ?? "Release"} · {s.data.ref}
        </div>
        <div className="mt-0.5 font-semibold text-slate-900">{s.data.title}</div>
        <div className="mt-1">
          Status: {s.data.status} / {s.data.stage}
        </div>
        <div className="mt-2 border-t border-slate-100 pt-2">
          Schedule: {formatDateTime(s.data.start)} – {formatDateTime(s.data.end)}
        </div>
        <div>Created: {formatDateTime(s.data.createdAt)}</div>
        <div className="mt-1 flex items-center gap-1.5">
          Type:
          <span className="rounded px-1.5 py-0.5 text-sd-text" style={{ backgroundColor: tint(s.data.color) }}>
            {s.data.type}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ href: "/releases", label: "Releases" }}
        title="Release calendar"
        description={`Scheduled releases from their start to their end, shown in ${zone}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {can(user, "releases", "create") ? (
              <Link href="/releases/new" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
                New release
              </Link>
            ) : null}
            <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
              <Link href="/releases" title="List view" className="flex w-[2rem] items-center justify-center text-sd-muted hover:bg-slate-50">
                <List className="h-4 w-4" aria-hidden />
                <span className="sr-only">List</span>
              </Link>
              <Link href={qs({})} aria-current="page" title="Calendar view" className="flex w-[2rem] items-center justify-center bg-indigo-50 text-indigo-700">
                <CalendarDays className="h-4 w-4" aria-hidden />
                <span className="sr-only">Calendar</span>
              </Link>
            </nav>
          </div>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={qs({ date: anchor.minus(step).toISODate()! })} className="rounded border border-slate-300 p-1 hover:bg-slate-50" aria-label={view === "week" ? "Previous week" : "Previous month"}>
            <ChevronLeft className="h-4 w-4" aria-hidden />
          </Link>
          <Link href={qs({ date: anchor.plus(step).toISODate()! })} className="rounded border border-slate-300 p-1 hover:bg-slate-50" aria-label={view === "week" ? "Next week" : "Next month"}>
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
          <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
          <Link href={qs({ date: DateTime.now().setZone(zone).toISODate()! })} className="text-sm text-indigo-700 hover:underline">
            Today
          </Link>
          {/* Jump to a month, as the reference's month and year picker. */}
          <form action="/releases/calendar" className="flex items-center gap-1.5">
            <input type="hidden" name="view" value={view} />
            {siteId ? <input type="hidden" name="site" value={siteId} /> : null}
            {service ? <input type="hidden" name="service" value={service} /> : null}
            <label htmlFor="calendar-month" className="sr-only">
              Go to month
            </label>
            <Input id="calendar-month" name="date" type="month" defaultValue={month.toFormat("yyyy-MM")} className="w-40" />
            <Button type="submit" variant="secondary">
              Go
            </Button>
          </form>
        </div>
        <nav aria-label="Calendar span" className="inline-flex overflow-hidden rounded border border-sd-input text-sm">
          {(["week", "month"] as const).map((v) => (
            <Link key={v} href={qs({ view: v })} aria-current={view === v ? "page" : undefined} className={cx("px-3 py-1", view === v ? "bg-indigo-50 font-medium text-indigo-700" : "bg-white text-slate-600 hover:bg-slate-50")}>
              {v === "week" ? "Week" : "Month"}
            </Link>
          ))}
        </nav>
      </div>

      <form action="/releases/calendar" aria-label="Filter by" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <input type="hidden" name="view" value={view} />
        <input type="hidden" name="date" value={anchor.toISODate()!} />
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-500">Site</span>
          <Select name="site" defaultValue={siteId} placeholder="All sites" options={sites.map((s) => ({ value: s.id, label: s.name }))} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-500">Services affected</span>
          <Input name="service" defaultValue={service} placeholder="All services" className="w-56" />
        </label>
        <Button type="submit" variant="secondary">
          Apply
        </Button>
        {siteId || service ? (
          <Link href={`/releases/calendar?view=${view}&date=${anchor.toISODate()}`} className="text-sm text-indigo-700 hover:underline">
            Reset all filters
          </Link>
        ) : null}
      </form>

      <div className="hidden rounded-lg border border-slate-200 bg-white md:block" role="grid" aria-label={`Releases, ${title}`}>
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-xs font-medium uppercase tracking-wide text-slate-500">
          {(view === "week" ? Array.from({ length: 7 }, (_, i) => gridStart.plus({ days: i }).toFormat("d ccc")) : weekFrom(first)).map((w) => (
            <div key={w} className="px-2 py-1.5">
              {w}
            </div>
          ))}
        </div>
        {weeks.map((w) => {
          const segments = layoutWeek(w.toISODate()!, items);
          const lanes = segments.reduce((n, s) => Math.max(n, s.lane + 1), 0);
          return (
            <div key={w.toISODate()} className="relative border-b border-slate-100 last:border-b-0">
              {/* Day cells behind the bars. */}
              <div className="absolute inset-0 grid grid-cols-7" aria-hidden>
                {Array.from({ length: 7 }, (_, i) => {
                  const d = w.plus({ days: i });
                  return <div key={i} className={cx("border-r border-slate-100 last:border-r-0", view === "month" && !d.hasSame(month, "month") && "bg-slate-50")} />;
                })}
              </div>
              <div className={cx("relative grid grid-cols-7 content-start gap-y-1 pb-2", view === "week" ? "min-h-64" : "min-h-24")} style={{ gridTemplateRows: `auto repeat(${Math.max(lanes, 1)}, auto)` }}>
                {view === "month"
                  ? Array.from({ length: 7 }, (_, i) => {
                      const d = w.plus({ days: i });
                      return (
                        <div key={i} className="px-2 pt-1 text-xs" style={{ gridColumn: i + 1, gridRow: 1 }}>
                          <span className={cx(d.toISODate() === today ? "inline-block rounded bg-indigo-600 px-1.5 text-white" : d.hasSame(month, "month") ? "text-slate-700" : "text-slate-400")}>{d.day}</span>
                        </div>
                      );
                    })
                  : <div className="h-1" style={{ gridColumn: "1 / span 7", gridRow: 1 }} />}
                {segments.map((s) => barLink(s, view === "week"))}
              </div>
            </div>
          );
        })}
      </div>

      {/* Small screens: the same releases as a list. */}
      <ul className="space-y-2 md:hidden" aria-label="Scheduled releases">
        {bars.length === 0 ? <li className="text-sm text-slate-500">No releases scheduled in this period.</li> : null}
        {bars.map((b) => (
          <li key={b.id} className="rounded-md border-l-4 border-slate-200 bg-white p-2 text-sm" style={{ borderLeftColor: b.color }}>
            <div className="text-xs text-slate-500">
              {formatDateTime(b.start)} – {formatDateTime(b.end)} · {b.type}
            </div>
            <Link href={`/releases/${b.number}`} className="text-indigo-700 hover:underline">
              {b.ref} {b.title}
            </Link>
          </li>
        ))}
      </ul>

      <ul aria-label="Release types" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
        <li className="font-medium">Type</li>
        {[...types, { name: "N/A", color: null }].map((t) => (
          <li key={t.name} className="flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.color || NO_TYPE }} aria-hidden />
            {t.name}
          </li>
        ))}
      </ul>
      {bars.length ? <p className="text-sm text-slate-500">{bars.length} release(s) in this period.</p> : <p className="hidden text-sm text-slate-500 md:block">No releases scheduled in this period.</p>}
    </div>
  );
}
