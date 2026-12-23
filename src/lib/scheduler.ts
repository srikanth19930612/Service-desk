// The scheduler: one person's week (what is due, scheduled or planned) and the team's
// availability (leave, holidays and load per technician per day, for a week or a month). Days are counted in the
// desk's time zone. Every count goes through the viewer's own scope for that module, so a
// technician with "own" access only ever counts their own records.
import { DateTime } from "luxon";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { listTasks, type TaskRow } from "@/lib/my-tasks";
import { onlineTechnicians } from "@/lib/presence";
import { scopeFor } from "@/lib/permissions";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { startOfDay } from "@/lib/tasks/progress";
import { appTimeZone } from "@/lib/time";

export const MAX_TECHNICIANS = 100;
const OPEN = { status: { statusType: "IN_PROGRESS" as const } };

/**
 * The first day of the week that contains the given day (yyyy-MM-dd), or this week. Weeks start
 * on `first` (luxon weekday: 1 = Monday, 6 = Saturday, 7 = Sunday; Instance settings).
 */
export function weekStart(param: unknown, zone = appTimeZone(), first = 1): DateTime {
  const asked = typeof param === "string" && /^\d{4}-\d{2}-\d{2}$/.test(param) ? DateTime.fromISO(param, { zone }) : null;
  const day = asked?.isValid ? asked : DateTime.now().setZone(zone);
  return day.startOf("day").minus({ days: (day.weekday - first + 7) % 7 });
}

export const weekDays = (start: DateTime) => Array.from({ length: 7 }, (_, i) => start.plus({ days: i }));
const dayKey = (d: Date, zone: string) => DateTime.fromJSDate(d, { zone }).toISODate()!;
/** When a task is due in the desk's zone. Phase 411: one due on a day (a project task) has its place at the start of that day. */
const taskTime = (t: TaskRow, zone: string) => (t.dueAt && t.wholeDay ? startOfDay(t.dueAt, zone) : t.dueAt);

/** Holiday names by yyyy-MM-dd for a holiday group (recurring ones repeat every year). */
function holidayLookup(holidays: { name: string; date: Date; recurring: boolean }[], days: DateTime[]) {
  const out = new Map<string, string>();
  for (const d of days) {
    const iso = d.toISODate()!;
    const h = holidays.find((x) => {
      const hd = x.date.toISOString().slice(0, 10);
      return hd === iso || (x.recurring && hd.slice(5) === iso.slice(5));
    });
    if (h) out.set(iso, h.name);
  }
  return out;
}

export type DayCell = {
  date: string;
  /** Unavailability that day: leave (a type marked leave, or no type) or not (a meeting, away). */
  leave: { reason: string | null; isLeave: boolean; type: string | null; color: string | null } | null;
  holiday: string | null;
  /** Not a working day in the technician's site's operational hours (Saturday and Sunday by default). */
  weekend: boolean;
  due: number;
  changes: number;
  tasks: number;
};
export type TeamRow = { id: string; name: string; online: boolean; days: DayCell[] };

/** Leave reasons are shown to the person themself and to whoever manages leave. */
export const seesReasons = (viewer: CurrentUser) => scopeFor(viewer.grants, "admin.automation", "manage") !== null;

/** The first day of the month (yyyy-MM) asked for, or of this month. */
export function monthStart(param: unknown, zone = appTimeZone()): DateTime {
  const asked = typeof param === "string" && /^\d{4}-\d{2}$/.test(param) ? DateTime.fromFormat(param, "yyyy-MM", { zone }) : null;
  return (asked?.isValid ? asked : DateTime.now().setZone(zone)).startOf("month");
}

/** Weekdays (0 = Sunday ... 6 = Saturday) that are not worked under some operational hours. */
function offWeekdays(hours: { is24x7: boolean; days: { weekday: number; isWorkingDay: boolean }[] } | null | undefined) {
  if (!hours) return new Set([0, 6]);
  if (hours.is24x7) return new Set<number>();
  return new Set(hours.days.filter((d) => !d.isWorkingDay).map((d) => d.weekday));
}

/**
 * The team's availability over `days` days from `start` (a week for the scheduler's week
 * view, a month for the availability chart): per technician and day, unavailability,
 * holidays and weekends of their site, and the open requests due, changes starting and
 * tasks due that the viewer can see.
 */
export async function teamAvailability(
  viewer: CurrentUser,
  start: DateTime,
  opts: { groupId?: string; siteId?: string; technicianId?: string; days?: number } = {},
) {
  const zone = start.zoneName ?? appTimeZone();
  const days = Array.from({ length: opts.days ?? 7 }, (_, i) => start.plus({ days: i }));
  const from = start.toJSDate();
  const to = start.plus({ days: days.length }).toJSDate();
  const techs = await db.user.findMany({
    where: {
      userType: "TECHNICIAN",
      isActive: true,
      ...(opts.groupId ? { technicianGroups: { some: { groupId: opts.groupId } } } : {}),
      ...(opts.siteId ? { siteId: opts.siteId } : {}),
      ...(opts.technicianId ? { id: opts.technicianId } : {}),
    },
    orderBy: { name: "asc" },
    take: MAX_TECHNICIANS,
    select: { id: true, name: true, siteId: true },
  });
  const ids = techs.map((t) => t.id);
  const reqScope = requestWhereFor(viewer, "view");
  const chgScope = changeWhereFor(viewer, "view");
  const [leave, sites, defaultGroup, defaultHours, requests, changes, tasks, online] = await Promise.all([
    db.technicianUnavailability.findMany({
      where: { userId: { in: ids }, startsAt: { lt: to }, endsAt: { gt: from } },
      orderBy: { startsAt: "asc" },
      include: { type: { select: { name: true, isLeave: true, color: true } } },
    }),
    db.site.findMany({ select: { id: true, holidayGroupId: true, operationalHours: { select: { is24x7: true, days: { select: { weekday: true, isWorkingDay: true } } } } } }),
    db.holidayGroup.findFirst({ where: { isDefault: true }, include: { holidays: true } }),
    db.operationalHours.findFirst({ where: { isDefault: true }, select: { is24x7: true, days: { select: { weekday: true, isWorkingDay: true } } } }),
    reqScope
      ? db.request.findMany({ where: { AND: [reqScope, OPEN, { technicianId: { in: ids } }, { resolutionDueAt: { gte: from, lt: to } }] }, select: { technicianId: true, resolutionDueAt: true } })
      : [],
    chgScope
      ? db.change.findMany({
          where: { AND: [chgScope, { isDeleted: false, completedAt: null }, { scheduledStart: { gte: from, lt: to } }, { OR: [{ ownerId: { in: ids } }, { implementerId: { in: ids } }] }] },
          select: { ownerId: true, implementerId: true, scheduledStart: true },
        })
      : [],
    listTasks(viewer, { who: "all", open: true }, 1000),
    onlineTechnicians(),
  ]);
  const groupIds = [...new Set(sites.map((s) => s.holidayGroupId).filter(Boolean))] as string[];
  const groups = groupIds.length ? await db.holidayGroup.findMany({ where: { id: { in: groupIds } }, include: { holidays: true } }) : [];
  const holidaysFor = new Map<string | null, Map<string, string>>();
  const lookupFor = (siteId: string | null) => {
    const groupId = sites.find((s) => s.id === siteId)?.holidayGroupId ?? defaultGroup?.id ?? null;
    if (!holidaysFor.has(groupId)) {
      const g = groups.find((x) => x.id === groupId) ?? (groupId === defaultGroup?.id ? defaultGroup : null);
      holidaysFor.set(groupId, holidayLookup(g?.holidays ?? [], days));
    }
    return holidaysFor.get(groupId)!;
  };
  const offFor = (siteId: string | null) => offWeekdays(sites.find((s) => s.id === siteId)?.operationalHours ?? defaultHours);
  const showReasons = seesReasons(viewer);
  const onlineIds = new Set(online.map((o) => o.id));

  // Count once per technician and day instead of scanning the lists for every cell.
  const counts = new Map<string, { due: number; changes: number; tasks: number }>();
  const bump = (techId: string | null, at: Date | null, key: "due" | "changes" | "tasks") => {
    if (!techId || !at) return;
    const k = `${techId}|${dayKey(at, zone)}`;
    const c = counts.get(k) ?? { due: 0, changes: 0, tasks: 0 };
    c[key] += 1;
    counts.set(k, c);
  };
  for (const r of requests) bump(r.technicianId, r.resolutionDueAt, "due");
  for (const c of changes) {
    bump(c.ownerId, c.scheduledStart, "changes");
    if (c.implementerId !== c.ownerId) bump(c.implementerId, c.scheduledStart, "changes");
  }
  for (const t of tasks.rows) if (ids.includes(t.ownerId ?? "")) bump(t.ownerId, taskTime(t, zone), "tasks");

  const rows: TeamRow[] = techs.map((t) => {
    const hol = lookupFor(t.siteId);
    const off = offFor(t.siteId);
    const mine = leave.filter((l) => l.userId === t.id);
    return {
      id: t.id,
      name: t.name,
      online: onlineIds.has(t.id),
      days: days.map((d) => {
        const iso = d.toISODate()!;
        const dayStart = d.toJSDate();
        const dayEnd = d.plus({ days: 1 }).toJSDate();
        // Leave wins over other unavailability on the same day.
        const that = mine.filter((l) => l.startsAt < dayEnd && l.endsAt > dayStart);
        const away = that.find((l) => l.type?.isLeave ?? true) ?? that[0];
        const visible = showReasons || t.id === viewer.id;
        const c = counts.get(`${t.id}|${iso}`);
        return {
          date: iso,
          leave: away
            ? { reason: visible ? (away.reason ?? null) : null, isLeave: away.type?.isLeave ?? true, type: visible ? (away.type?.name ?? null) : null, color: away.type?.color ?? null }
            : null,
          holiday: hol.get(iso) ?? null,
          weekend: off.has(d.weekday % 7),
          due: c?.due ?? 0,
          changes: c?.changes ?? 0,
          tasks: c?.tasks ?? 0,
        };
      }),
    };
  });
  return { days, rows, more: techs.length === MAX_TECHNICIANS };
}

/** `wholeDay`: due on that day, at no time of it (listed first under the day). */
export type AgendaItem = { time: Date; wholeDay?: boolean; kind: string; title: string; href: string };

/** One person's week: their requests due, changes they own or carry out, tasks, reminders. */
export async function myWeek(viewer: CurrentUser, start: DateTime) {
  const zone = start.zoneName ?? appTimeZone();
  const from = start.toJSDate();
  const to = start.plus({ days: 7 }).toJSDate();
  const reqScope = requestWhereFor(viewer, "view");
  const chgScope = changeWhereFor(viewer, "view");
  const [settings, itsm, requests, changes, tasks, reminders, leave] = await Promise.all([
    getSetting("requests"),
    getSetting("itsm"),
    reqScope
      ? db.request.findMany({
          where: { AND: [reqScope, OPEN, { technicianId: viewer.id }, { resolutionDueAt: { gte: from, lt: to } }] },
          select: { number: true, kind: true, subject: true, resolutionDueAt: true },
          take: 200,
        })
      : [],
    chgScope
      ? db.change.findMany({
          where: { AND: [chgScope, { isDeleted: false, completedAt: null }, { scheduledStart: { gte: from, lt: to } }, { OR: [{ ownerId: viewer.id }, { implementerId: viewer.id }] }] },
          select: { number: true, title: true, scheduledStart: true },
          take: 200,
        })
      : [],
    listTasks(viewer, { who: "mine", open: true }, 500),
    db.reminder.findMany({ where: { userId: viewer.id, completedAt: null, remindAt: { gte: from, lt: to } }, take: 200 }),
    db.technicianUnavailability.findMany({ where: { userId: viewer.id, startsAt: { lt: to }, endsAt: { gt: from } } }),
  ]);
  const items: AgendaItem[] = [
    ...requests.map((r) => ({ time: r.resolutionDueAt!, kind: "Request due", title: `${formatRef(r, settings)} ${r.subject}`, href: `/requests/${r.number}` })),
    ...changes.map((c) => ({ time: c.scheduledStart!, kind: "Change starts", title: `${itsm.changePrefix}${c.number} ${c.title}`, href: `/changes/${c.number}` })),
    ...tasks.rows.map((t) => ({ t, time: taskTime(t, zone) })).filter(({ time }) => time && time >= from && time < to).map(({ t, time }) => ({ time: time!, wholeDay: t.wholeDay, kind: `${t.module === "Activity" ? "Activity" : "Task"} due`, title: t.title, href: t.href })),
    ...reminders.map((r) => ({ time: r.remindAt, kind: "Reminder", title: r.note, href: "/reminders" })),
  ].sort((a, b) => a.time.getTime() - b.time.getTime());
  const byDay = weekDays(start).map((d) => {
    const iso = d.toISODate()!;
    const dayStart = d.toJSDate();
    const dayEnd = d.plus({ days: 1 }).toJSDate();
    return { day: d, onLeave: leave.some((l) => l.startsAt < dayEnd && l.endsAt > dayStart), items: items.filter((i) => dayKey(i.time, zone) === iso) };
  });
  return { days: byDay };
}
