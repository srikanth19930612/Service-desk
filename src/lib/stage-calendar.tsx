// Phase 268: the stages' own schedules on the release and change calendars ("Showing: Stage
// schedules"): a release's Development to Review (Phase 202) and a change's UAT and Release (Phase 205),
// each drawn from its scheduled dates, or dashed from its actual ones when no schedule is set
// (stageWindow). Only records the person may see, not in the trash, within the site and services
// filters (the record's own), as the calendars' other modes; and only the stages the person's release
// or change roles show them (Setup > Release / Change roles: View), as the record's Stages tab.
import type { Prisma } from "@/generated/prisma/client";
import type { CalendarEntry } from "@/components/schedule-calendar";
import { barEnd } from "@/lib/calendar-period";
import { CHANGE_SCHEDULE_FIELDS } from "@/lib/changes/stage-schedule";
import { changeWhereFor } from "@/lib/changes/scope";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { SCHEDULED_STAGES, stageWindow, windowInPeriod, type StageSchedule } from "@/lib/releases/stage-schedule";
import { releaseWhereFor } from "@/lib/releases/scope";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import type { ScopedUser } from "@/lib/requests/scope";
import { stageRights, type StageModuleKey } from "@/lib/stage-roles";
import { formatDateTime } from "@/lib/time";

/** Each stage's colour on the calendars (clear of the windows' red and green and the downtimes' amber). */
export const STAGE_COLORS: Record<string, string> = {
  development: "#2563eb",
  testing: "#7c3aed",
  uat: "#0891b2",
  deployment: "#db2777",
  training: "#0d9488",
  review: "#475569",
  release: "#db2777",
};

/** One stage's schedule to draw. */
export type StageBar = {
  key: string;
  module: "release" | "change";
  recordId: string;
  number: number;
  title: string;
  status: string;
  stage: string;
  stageLabel: string;
  start: Date;
  end: Date;
  actual: boolean;
  schedule: StageSchedule;
};

type Filters = { siteId?: string; service?: string };
/** At most this many stage rows are read for one calendar. */
export const STAGE_CAP = 500;

/** A date pair overlapping [from, to), with one-sided pairs on their own moment (the database's half of windowInPeriod). */
function overlaps(start: "scheduledStart" | "actualStart", end: "scheduledEnd" | "actualEnd", from: Date, to: Date) {
  return {
    OR: [
      { [start]: { lt: to }, [end]: { gt: from } },
      { [start]: null, [end]: { gte: from, lt: to } },
      { [end]: null, [start]: { gte: from, lt: to } },
    ],
  };
}

/** Stage rows whose drawn window may fall in the period: the scheduled dates, or the actual ones when none is scheduled. */
function stageRowsWhere(from: Date, to: Date) {
  return {
    OR: [overlaps("scheduledStart", "scheduledEnd", from, to), { AND: [{ scheduledStart: null, scheduledEnd: null }, overlaps("actualStart", "actualEnd", from, to)] }],
  };
}

const dates = (r: StageSchedule): StageSchedule => ({ scheduledStart: r.scheduledStart, scheduledEnd: r.scheduledEnd, actualStart: r.actualStart, actualEnd: r.actualEnd });

/** Only the stages the person's roles show them on each record (once per record), as its Stages tab. */
async function viewable(user: ScopedUser, module: StageModuleKey, found: StageBar[]) {
  const rights = new Map(await Promise.all([...new Set(found.map((b) => b.recordId))].map(async (id) => [id, await stageRights(user, module, id)] as const)));
  return found.filter((b) => rights.get(b.recordId)?.canView(b.stage) !== false);
}

/** The rows' windows that fall in the period (the query and the bars agree), in time order. */
function bars<R extends StageSchedule & { id: string; stage: string }>(rows: R[], from: Date, to: Date, make: (r: R, w: { start: Date; end: Date; actual: boolean }) => StageBar) {
  const out: StageBar[] = [];
  for (const r of rows) {
    const w = stageWindow(dates(r));
    if (w && windowInPeriod(w, from, to)) out.push(make(r, w));
  }
  return out.sort((a, b) => a.start.getTime() - b.start.getTime() || a.number - b.number);
}

/** The release stages' schedules in [from, to) of the releases `user` may see, the stages their roles show. */
export async function releaseStageBars(user: ScopedUser, from: Date, to: Date, filters: Filters = {}): Promise<{ bars: StageBar[]; capped: boolean }> {
  const scope = releaseWhereFor(user, "view");
  if (!scope) return { bars: [], capped: false };
  const release: Prisma.ReleaseWhereInput = {
    AND: [scope, { isDeleted: false }, ...(filters.siteId ? [{ siteId: filters.siteId }] : []), ...(filters.service ? [{ servicesAffected: { contains: filters.service, mode: "insensitive" as const } }] : [])],
  };
  const rows = await db.releaseStageSchedule.findMany({
    where: { AND: [{ release }, { stage: { in: [...SCHEDULED_STAGES] } }, stageRowsWhere(from, to) as Prisma.ReleaseStageScheduleWhereInput] },
    // The earliest first, so the cap keeps them.
    orderBy: [{ scheduledStart: "asc" }, { actualStart: "asc" }, { id: "asc" }],
    take: STAGE_CAP + 1,
    include: { release: { select: { number: true, title: true, status: { select: { name: true } } } } },
  });
  const found = bars(rows.slice(0, STAGE_CAP), from, to, (r, w) => ({
    key: `release-stage-${r.id}`,
    module: "release",
    recordId: r.releaseId,
    number: r.release.number,
    title: r.release.title,
    status: r.release.status.name,
    stage: r.stage,
    stageLabel: RELEASE_STAGE_LABEL[r.stage] ?? r.stage,
    ...w,
    schedule: dates(r),
  }));
  return { bars: await viewable(user, "RELEASE", found), capped: rows.length > STAGE_CAP };
}

/** The change stages' schedules (UAT and Release) in [from, to) of the changes `user` may see, the stages their roles show. */
export async function changeStageBars(user: ScopedUser, from: Date, to: Date, filters: Filters = {}): Promise<{ bars: StageBar[]; capped: boolean }> {
  const scope = changeWhereFor(user, "view");
  if (!scope) return { bars: [], capped: false };
  const change: Prisma.ChangeWhereInput = {
    AND: [scope, { isDeleted: false }, ...(filters.siteId ? [{ siteId: filters.siteId }] : []), ...(filters.service ? [{ servicesAffected: { contains: filters.service, mode: "insensitive" as const } }] : [])],
  };
  const rows = await db.changeStageSchedule.findMany({
    where: { AND: [{ change }, { stage: { in: Object.keys(CHANGE_SCHEDULE_FIELDS) } }, stageRowsWhere(from, to) as Prisma.ChangeStageScheduleWhereInput] },
    orderBy: [{ scheduledStart: "asc" }, { actualStart: "asc" }, { id: "asc" }],
    take: STAGE_CAP + 1,
    include: { change: { select: { number: true, title: true, status: { select: { name: true } } } } },
  });
  const found = bars(rows.slice(0, STAGE_CAP), from, to, (r, w) => ({
    key: `change-stage-${r.id}`,
    module: "change",
    recordId: r.changeId,
    number: r.change.number,
    title: r.change.title,
    status: r.change.status.name,
    stage: r.stage,
    stageLabel: CHANGE_STAGE_LABEL[r.stage] ?? r.stage,
    ...w,
    schedule: dates(r),
  }));
  return { bars: await viewable(user, "CHANGE", found), capped: rows.length > STAGE_CAP };
}

const span = (a: Date | null, b: Date | null) => (a || b ? `${a ? formatDateTime(a) : "—"} – ${b ? formatDateTime(b) : "—"}` : "—");

/** A stage's schedule as a calendar bar, linked to the stage on the record's Stages tab. */
export function stageEntry(b: StageBar, prefix: string): CalendarEntry {
  const ref = `${prefix}${b.number}`;
  return {
    key: b.key,
    href: `/${b.module}s/${b.number}?tab=stages#stage-${b.stage}`,
    label: `${ref} ${b.stageLabel}`,
    color: STAGE_COLORS[b.stage] ?? "#64748b",
    start: b.start,
    end: barEnd(b.start, b.end),
    dashed: b.actual,
    card: (
      <>
        <div className="text-slate-500">
          {b.module === "release" ? "Release" : "Change"} stage schedule · {ref}
        </div>
        <div className="mt-0.5 font-semibold text-slate-900">{b.stageLabel}</div>
        <div className="mt-1">{b.title}</div>
        <div>Status: {b.status}</div>
        <div className="mt-2 border-t border-slate-100 pt-2">Scheduled: {span(b.schedule.scheduledStart, b.schedule.scheduledEnd)}</div>
        <div>Actual: {span(b.schedule.actualStart, b.schedule.actualEnd)}</div>
        {b.actual ? <div className="mt-1 text-slate-500">No schedule set: drawn from the actual dates.</div> : null}
      </>
    ),
  };
}
