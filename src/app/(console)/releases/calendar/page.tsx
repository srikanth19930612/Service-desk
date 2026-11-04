import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarDays, List } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { CalendarLegend, CalendarNav, ScheduleCalendar, calendarHref } from "@/components/schedule-calendar";
import { Button, Input, PageHeader, Select } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { calendarPeriod } from "@/lib/calendar-period";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { releaseCalendarInclude, releaseEntry, scheduledReleasesWhere } from "@/lib/releases/calendar";
import { releaseWhereFor } from "@/lib/releases/scope";
import { getSetting } from "@/lib/settings";
import { viewerTimeZone } from "@/lib/time";

// Phase 141: the reference's release calendar. Each scheduled release is a bar from its
// scheduled start to its scheduled end, in its release type's colour, by month or by week.
export default async function ReleaseCalendarPage({ searchParams }: PageProps<"/releases/calendar">) {
  const user = await requireUser();
  const scope = releaseWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const zone = viewerTimeZone();
  const first = await firstWeekday();
  const period = calendarPeriod(sp, zone, first);
  const siteId = typeof sp.site === "string" ? sp.site : "";
  const service = typeof sp.service === "string" ? sp.service.trim().slice(0, 100) : "";
  const keep: Record<string, string> = { ...(siteId ? { site: siteId } : {}), ...(service ? { service } : {}) };

  const filters: Prisma.ReleaseWhereInput[] = [scope, scheduledReleasesWhere(period.gridStart.toJSDate(), period.gridEnd.toJSDate())];
  if (siteId) filters.push({ siteId });
  if (service) filters.push({ servicesAffected: { contains: service, mode: "insensitive" } });
  const [releases, types, sites, itsm] = await Promise.all([
    db.release.findMany({ where: { AND: filters }, orderBy: [{ scheduledStart: "asc" }, { number: "asc" }], take: 500, include: releaseCalendarInclude }),
    db.releaseType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true, color: true } }),
    db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getSetting("itsm"),
  ]);
  const entries = releases.map((r) => releaseEntry(r, itsm.releasePrefix));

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
              <Link href={calendarHref("/releases/calendar", period, keep)} aria-current="page" title="Calendar view" className="flex w-[2rem] items-center justify-center bg-indigo-50 text-indigo-700">
                <CalendarDays className="h-4 w-4" aria-hidden />
                <span className="sr-only">Calendar</span>
              </Link>
            </nav>
          </div>
        }
      />
      <CalendarNav basePath="/releases/calendar" period={period} keep={keep} zone={zone} />

      <form action="/releases/calendar" aria-label="Filter by" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <input type="hidden" name="view" value={period.view} />
        <input type="hidden" name="date" value={period.anchor.toISODate()!} />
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
          <Link href={calendarHref("/releases/calendar", period, {})} className="text-sm text-indigo-700 hover:underline">
            Reset all filters
          </Link>
        ) : null}
      </form>

      <ScheduleCalendar period={period} zone={zone} first={first} entries={entries} label="Releases" empty="No releases scheduled in this period." />
      <CalendarLegend title="Type" label="Release types" items={[...types, { name: "N/A", color: null }]} />
      {entries.length ? <p className="text-sm text-slate-500">{entries.length} release(s) in this period.</p> : null}
    </div>
  );
}
