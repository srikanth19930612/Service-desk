import Link from "next/link";
import { redirect } from "next/navigation";
import { DateTime } from "luxon";
import { CalendarDays, List, SquareKanban } from "lucide-react";
import type { Prisma } from "@/generated/prisma/client";
import { CalendarLegend, CalendarNav, NO_TYPE_COLOR, ScheduleCalendar, TypeChip, calendarHref, type CalendarEntry } from "@/components/schedule-calendar";
import { Badge, Button, Checkbox, Input, PageHeader, Select } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { APPROVED_PERIODS, approvedPeriodRange, barEnd, calendarPeriod, isApprovedPeriod } from "@/lib/calendar-period";
import { changeWhereFor } from "@/lib/changes/scope";
import { changeDowntimesInPeriod, type CalendarDowntime } from "@/lib/changes/calendar-downtimes";
import { CHANGE_SCHEDULE_FIELDS } from "@/lib/changes/stage-schedule";
import { changeStageBars, STAGE_CAP, STAGE_COLORS, stageEntry } from "@/lib/stage-calendar";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { occurrences } from "@/lib/changes/windows";
import { db } from "@/lib/db";
import { firstWeekday } from "@/lib/instance";
import { releaseCalendarInclude, releaseEntry, scheduledReleasesWhere } from "@/lib/releases/calendar";
import { releaseWhereFor } from "@/lib/releases/scope";
import { getSetting } from "@/lib/settings";
import { formatDateTime, viewerTimeZone } from "@/lib/time";

// Phase 142: the reference's change calendar, by month or by week. It shows either the
// scheduled changes (with the release schedule drawn over them when asked) or the freeze and
// maintenance windows, and an Approved changes panel lists the approved changes of a period.
// Phase 267: or the changes' planned downtimes; Phase 268: or their UAT and Release stages' schedules.
const WINDOW = { FREEZE: { label: "Freeze window", color: "#dc2626" }, MAINTENANCE: { label: "Maintenance window", color: "#16a34a" } } as const;
/** Downtime types have no colour of their own: every planned downtime is drawn in one. */
const DOWNTIME_COLOR = "#d97706";
/** What the calendar shows: the changes (the default), the windows, or (Phase 267) the planned downtimes. */
const SHOWING = { "": "Changes", windows: "Freeze and maintenance windows", downtimes: "Planned downtimes", stages: "Stage schedules" } as const;
type Showing = keyof typeof SHOWING;

/** Scheduled changes that overlap [from, to); a change with one of its two dates counts on that day. */
function scheduledChangesWhere(from: Date, to: Date): Prisma.ChangeWhereInput {
  return {
    isDeleted: false,
    OR: [
      { scheduledStart: { lt: to }, scheduledEnd: { gte: from } },
      { scheduledStart: null, scheduledEnd: { gte: from, lt: to } },
      { scheduledEnd: null, scheduledStart: { gte: from, lt: to } },
    ],
  };
}

const changeInclude = {
  changeType: { select: { name: true, color: true } },
  status: { select: { name: true } },
  template: { select: { name: true, preApproved: true } },
  workflow: { select: { stages: true } },
} as const;

type ChangeRow = Prisma.ChangeGetPayload<{ include: typeof changeInclude }>;

/** The approval status the hover card shows: CAB's decision, or a pre-approved standard change. */
function approvalLabel(c: ChangeRow) {
  if (c.template?.preApproved && !c.workflow.stages.includes("cab")) return "Pre-approved";
  return { NOT_REQUESTED: "Not configured", PENDING: "Waiting for CAB", APPROVED: "Approved", REJECTED: "Rejected" }[c.cabStatus];
}
/** What the Approved changes panel lists. */
const approvedWhere: Prisma.ChangeWhereInput = {
  OR: [{ cabStatus: "APPROVED" }, { template: { preApproved: true }, NOT: { workflow: { stages: { has: "cab" } } } }],
};

export default async function ChangeCalendarPage({ searchParams }: PageProps<"/changes/calendar">) {
  const user = await requireUser();
  const scope = changeWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const zone = viewerTimeZone();
  const first = await firstWeekday();
  const period = calendarPeriod(sp, zone, first);
  const show: Showing = sp.show === "windows" || sp.show === "downtimes" || sp.show === "stages" ? sp.show : "";
  const showWindows = show === "windows";
  const showDowntimes = show === "downtimes";
  const showStages = show === "stages";
  const siteId = typeof sp.site === "string" ? sp.site : "";
  const service = typeof sp.service === "string" ? sp.service.trim().slice(0, 100) : "";
  const relScope = releaseWhereFor(user, "view");
  const withReleases = sp.releases === "1" && Boolean(relScope);
  const approvedKey = isApprovedPeriod(sp.approved) ? sp.approved : "today";
  const keep: Record<string, string> = {
    ...(show ? { show } : {}),
    ...(siteId ? { site: siteId } : {}),
    ...(service ? { service } : {}),
    ...(withReleases ? { releases: "1" } : {}),
  };
  const from = period.gridStart.toJSDate();
  const to = period.gridEnd.toJSDate();

  const changeFilters: Prisma.ChangeWhereInput[] = [scope];
  if (siteId) changeFilters.push({ siteId });
  if (service) changeFilters.push({ servicesAffected: { contains: service, mode: "insensitive" } });
  const approvedRange = approvedPeriodRange(approvedKey, DateTime.now().setZone(zone), first);
  const [changes, releases, windows, approved, types, sites, itsm, downtimes, stages] = await Promise.all([
    show
      ? []
      : db.change.findMany({ where: { AND: [...changeFilters, scheduledChangesWhere(from, to)] }, orderBy: [{ scheduledStart: "asc" }, { number: "asc" }], take: 500, include: changeInclude }),
    withReleases && relScope && !show
      ? db.release.findMany({
          where: { AND: [relScope, scheduledReleasesWhere(from, to), ...(siteId ? [{ siteId }] : []), ...(service ? [{ servicesAffected: { contains: service, mode: "insensitive" as const } }] : [])] },
          orderBy: [{ scheduledStart: "asc" }, { number: "asc" }],
          take: 200,
          include: releaseCalendarInclude,
        })
      : [],
    showWindows ? db.changeWindow.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }) : [],
    db.change.findMany({
      where: { AND: [...changeFilters, approvedWhere, scheduledChangesWhere(approvedRange.from, approvedRange.to)] },
      orderBy: [{ scheduledStart: "asc" }, { number: "asc" }],
      take: 100,
      include: changeInclude,
    }),
    db.changeType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, color: true } }),
    db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getSetting("itsm"),
    showDowntimes ? changeDowntimesInPeriod(scope, from, to, { siteId, service }) : ([] as CalendarDowntime[]),
    showStages ? changeStageBars(user, from, to, { siteId, service }) : { bars: [], capped: false },
  ]);

  const changeEntry = (c: ChangeRow): CalendarEntry => {
    const ref = `${itsm.changePrefix}${c.number}`;
    const color = c.changeType?.color || NO_TYPE_COLOR;
    const start = (c.scheduledStart ?? c.scheduledEnd)!;
    const end = (c.scheduledEnd ?? c.scheduledStart)!;
    const excerpt = (c.description ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    return {
      key: `change-${c.id}`,
      href: `/changes/${c.number}`,
      label: `${ref} ${c.title}`,
      color,
      start,
      end,
      card: (
        <>
          <div className="text-slate-500">
            {c.template?.name ?? "Change"} · {ref}
          </div>
          <div className="mt-0.5 font-semibold text-slate-900">{c.title}</div>
          <div className="mt-1">
            Status: {c.status.name} / {CHANGE_STAGE_LABEL[c.stage] ?? c.stage}
          </div>
          {excerpt ? <div className="mt-1 line-clamp-2 text-slate-500">{excerpt}</div> : null}
          <div className="mt-2 border-t border-slate-100 pt-2">
            Scheduled: {formatDateTime(start)} – {formatDateTime(end)}
          </div>
          <div>Created: {formatDateTime(c.createdAt)}</div>
          <div>Approval status: {approvalLabel(c)}</div>
          <div className="mt-1 flex items-center gap-1.5">
            Change type: <TypeChip name={c.changeType?.name ?? "N/A"} color={color} />
          </div>
        </>
      ),
    };
  };
  const typeName = new Map(types.map((t) => [t.id, t.name]));
  const windowEntries: CalendarEntry[] = windows.flatMap((w) =>
    occurrences(w, from, to).map((o, i) => ({
      key: `window-${w.id}-${i}`,
      href: can(user, "admin.helpdesk", "manage") ? `/admin/change-windows/${w.id}` : undefined,
      label: w.name,
      color: WINDOW[w.kind].color,
      start: o.start,
      // A window ending at midnight does not take the next day.
      end: new Date(o.end.getTime() - 1),
      card: (
        <>
          <div className="text-slate-500">{WINDOW[w.kind].label}</div>
          <div className="mt-0.5 font-semibold text-slate-900">{w.name}</div>
          {w.description ? <div className="mt-1 text-slate-500">{w.description}</div> : null}
          <div className="mt-2 border-t border-slate-100 pt-2">
            {formatDateTime(o.start)} – {formatDateTime(o.end)}
          </div>
          <div>Applies to: {w.changeTypeIds.length ? w.changeTypeIds.map((id) => typeName.get(id) ?? "—").join(", ") : "All changes"}</div>
        </>
      ),
    })),
  );
  // Phase 267: a planned downtime, linked to its change's Planning tab, where it is kept.
  const downtimeEntry = (d: CalendarDowntime): CalendarEntry => {
    const ref = `${itsm.changePrefix}${d.changeNumber}`;
    return {
      key: d.key,
      href: `/changes/${d.changeNumber}?tab=planning`,
      label: `${ref} ${d.description}`,
      color: DOWNTIME_COLOR,
      start: d.start,
      end: barEnd(d.start, d.end),
      card: (
        <>
          <div className="text-slate-500">Planned downtime · {ref}</div>
          <div className="mt-0.5 font-semibold text-slate-900">{d.description}</div>
          <div className="mt-1">{d.changeTitle}</div>
          <div className="mt-2 border-t border-slate-100 pt-2">
            Scheduled: {formatDateTime(d.start)} – {formatDateTime(d.end)}
          </div>
          <div>Downtime type: {d.type ?? "—"}</div>
          {d.services ? <div>Services affected: {d.services}</div> : null}
          {d.cis.length ? <div>CIs involved: {d.cis.join(", ")}</div> : null}
        </>
      ),
    };
  };
  const entries = showWindows
    ? windowEntries
    : showDowntimes
      ? downtimes.map(downtimeEntry)
      : showStages
        ? stages.bars.map((b) => stageEntry(b, itsm.changePrefix))
        : [...changes.map(changeEntry), ...releases.map((r) => releaseEntry(r, itsm.releasePrefix, { dashed: true }))];
  const base = "/changes/calendar";

  return (
    <div className="space-y-4">
      <PageHeader
        back={{ href: "/changes", label: "Changes" }}
        title="Change calendar"
        description={`Scheduled changes, the freeze and maintenance windows, or the changes' planned downtimes or stage schedules, shown in ${zone}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {can(user, "changes", "create") ? (
              <Link href="/changes/new" className="rounded-md border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-50">
                New change
              </Link>
            ) : null}
            <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
              <Link href="/changes?layout=list" title="List view" className="flex w-[2rem] items-center justify-center text-sd-muted hover:bg-slate-50">
                <List className="h-4 w-4" aria-hidden />
                <span className="sr-only">List</span>
              </Link>
              <Link href="/changes?layout=board" title="Board view" className="flex w-[2rem] items-center justify-center text-sd-muted hover:bg-slate-50">
                <SquareKanban className="h-4 w-4" aria-hidden />
                <span className="sr-only">Board</span>
              </Link>
              <Link href={calendarHref(base, period, keep)} aria-current="page" title="Calendar view" className="flex w-[2rem] items-center justify-center bg-indigo-50 text-indigo-700">
                <CalendarDays className="h-4 w-4" aria-hidden />
                <span className="sr-only">Calendar</span>
              </Link>
            </nav>
          </div>
        }
      />
      <CalendarNav basePath={base} period={period} keep={keep} zone={zone} />

      <form action={base} aria-label="Filter by" className="flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <input type="hidden" name="view" value={period.view} />
        <input type="hidden" name="date" value={period.anchor.toISODate()!} />
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-500">Showing</span>
          <Select
            name="show"
            defaultValue={show}
            options={Object.entries(SHOWING).map(([value, label]) => ({ value, label }))}
          />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-500">Site</span>
          <Select name="site" defaultValue={siteId} placeholder="All sites" options={sites.map((s) => ({ value: s.id, label: s.name }))} />
        </label>
        <label className="text-sm">
          <span className="mb-1 block text-xs font-medium text-slate-500">Services affected</span>
          <Input name="service" defaultValue={service} placeholder="All services" className="w-56" />
        </label>
        {/* The release schedule is drawn over the changes only. */}
        {relScope && !show ? <Checkbox name="releases" value="1" label="Release schedule" defaultChecked={withReleases} /> : null}
        <Button type="submit" variant="secondary">
          Apply
        </Button>
        {siteId || service || withReleases ? (
          <Link href={calendarHref(base, period, show ? { show } : {})} className="text-sm text-indigo-700 hover:underline">
            Reset all filters
          </Link>
        ) : null}
      </form>
      {showWindows && (siteId || service) ? <p className="text-xs text-slate-500">Windows apply to every site and service, so the filters leave them as they are.</p> : null}

      {stages.capped ? <p className="text-sm text-amber-800">Only the first {STAGE_CAP} stage schedules are drawn. Narrow the filters to see the rest.</p> : null}
      <ScheduleCalendar
        period={period}
        zone={zone}
        first={first}
        entries={entries}
        label={SHOWING[show]}
        empty={
          showWindows ? "No freeze or maintenance windows in this period." : showDowntimes ? "No downtimes planned in this period." : showStages ? "No stage schedules in this period." : "No changes scheduled in this period."
        }
      />
      {showWindows ? (
        <CalendarLegend title="Window" label="Window kinds" items={[{ name: "Freeze", color: WINDOW.FREEZE.color }, { name: "Maintenance", color: WINDOW.MAINTENANCE.color }]} />
      ) : showDowntimes ? (
        <CalendarLegend title="Downtime" label="Downtimes" items={[{ name: "Planned downtime", color: DOWNTIME_COLOR }]} />
      ) : showStages ? (
        <>
          <CalendarLegend title="Stage" label="Stages" items={Object.keys(CHANGE_SCHEDULE_FIELDS).map((s) => ({ name: CHANGE_STAGE_LABEL[s] ?? s, color: STAGE_COLORS[s] }))} />
          <p className="text-xs text-slate-500">A dashed bar is a stage with no schedule set, drawn from its actual dates (the Release stage has only those).</p>
        </>
      ) : (
        <CalendarLegend title="Change type" label="Change types" items={[...types, { name: "N/A", color: null }]} />
      )}
      {withReleases && !show ? <p className="text-xs text-slate-500">Releases are drawn with a dashed border, in their release type&apos;s colour.</p> : null}

      {/* The reference's Approved changes panel. */}
      <details className="rounded-lg border border-slate-200 bg-white p-3" open={typeof sp.approved === "string"}>
        <summary className="cursor-pointer text-sm font-semibold text-slate-900">Approved changes</summary>
        <section aria-label="Approved changes" className="mt-3 space-y-3">
          <form action={base} className="flex flex-wrap items-end gap-2">
            {Object.entries({ ...keep, view: period.view, date: period.anchor.toISODate()! }).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            <label className="text-sm">
              <span className="mb-1 block text-xs font-medium text-slate-500">Period</span>
              <Select name="approved" defaultValue={approvedKey} options={Object.entries(APPROVED_PERIODS).map(([value, label]) => ({ value, label }))} />
            </label>
            <Button type="submit" variant="secondary">
              Show
            </Button>
          </form>
          {approved.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {approved.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-2 py-1.5">
                  <Link href={`/changes/${c.number}`} className="text-indigo-700 hover:underline">
                    {itsm.changePrefix}
                    {c.number} {c.title}
                  </Link>
                  <Badge color={c.changeType?.color ?? NO_TYPE_COLOR}>{c.changeType?.name ?? "N/A"}</Badge>
                  <span className="text-xs text-slate-500">
                    {formatDateTime(c.scheduledStart ?? c.scheduledEnd)} – {formatDateTime(c.scheduledEnd ?? c.scheduledStart)} · {approvalLabel(c)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No changes during this time period.</p>
          )}
        </section>
      </details>
    </div>
  );
}
