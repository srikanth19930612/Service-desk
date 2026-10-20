// The scheduler: one person's week (what is due, scheduled or planned) and the team's
// availability (leave, holidays and load per technician per day). Days are counted in the
// desk's time zone. Every count goes through the viewer's own scope for that module, so a
// technician with "own" access only ever counts their own records.
import { DateTime } from "luxon";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { listTasks } from "@/lib/my-tasks";
import { scopeFor } from "@/lib/permissions";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";

export const MAX_TECHNICIANS = 100;
const OPEN = { status: { statusType: "IN_PROGRESS" as const } };

/** The Monday starting the week that contains the given day (yyyy-MM-dd), or this week. */
export function weekStart(param: unknown, zone = appTimeZone()): DateTime {
  const asked = typeof param === "string" && /^\d{4}-\d{2}-\d{2}$/.test(param) ? DateTime.fromISO(param, { zone }) : null;
  const day = asked?.isValid ? asked : DateTime.now().setZone(zone);
  return day.startOf("day").minus({ days: day.weekday - 1 });
}

export const weekDays = (start: DateTime) => Array.from({ length: 7 }, (_, i) => start.plus({ days: i }));
const dayKey = (d: Date, zone: string) => DateTime.fromJSDate(d, { zone }).toISODate()!;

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

export type DayCell = { date: string; leave: { reason: string | null } | null; holiday: string | null; due: number; changes: number; tasks: number };
export type TeamRow = { id: string; name: string; days: DayCell[] };

/** Leave reasons are shown to the person themself and to whoever manages leave. */
const seesReasons = (viewer: CurrentUser) => scopeFor(viewer.grants, "admin.automation", "manage") !== null;

export async function teamAvailability(viewer: CurrentUser, start: DateTime, opts: { groupId?: string } = {}) {
  const zone = start.zoneName ?? appTimeZone();
  const days = weekDays(start);
  const from = start.toJSDate();
  const to = start.plus({ days: 7 }).toJSDate();
  const techs = await db.user.findMany({
    where: { userType: "TECHNICIAN", isActive: true, ...(opts.groupId ? { technicianGroups: { some: { groupId: opts.groupId } } } : {}) },
    orderBy: { name: "asc" },
    take: MAX_TECHNICIANS,
    select: { id: true, name: true, siteId: true },
  });
  const ids = techs.map((t) => t.id);
  const reqScope = requestWhereFor(viewer, "view");
  const chgScope = changeWhereFor(viewer, "view");
  const [leave, sites, defaultGroup, requests, changes, tasks] = await Promise.all([
    db.technicianUnavailability.findMany({ where: { userId: { in: ids }, startsAt: { lt: to }, endsAt: { gt: from } } }),
    db.site.findMany({ select: { id: true, holidayGroupId: true } }),
    db.holidayGroup.findFirst({ where: { isDefault: true }, include: { holidays: true } }),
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
  const showReasons = seesReasons(viewer);

  const rows: TeamRow[] = techs.map((t) => {
    const hol = lookupFor(t.siteId);
    return {
      id: t.id,
      name: t.name,
      days: days.map((d) => {
        const iso = d.toISODate()!;
        const dayStart = d.toJSDate();
        const dayEnd = d.plus({ days: 1 }).toJSDate();
        const off = leave.find((l) => l.userId === t.id && l.startsAt < dayEnd && l.endsAt > dayStart);
        return {
          date: iso,
          leave: off ? { reason: showReasons || t.id === viewer.id ? (off.reason ?? null) : null } : null,
          holiday: hol.get(iso) ?? null,
          due: requests.filter((r) => r.technicianId === t.id && dayKey(r.resolutionDueAt!, zone) === iso).length,
          changes: changes.filter((c) => (c.ownerId === t.id || c.implementerId === t.id) && dayKey(c.scheduledStart!, zone) === iso).length,
          tasks: tasks.rows.filter((x) => x.ownerId === t.id && x.dueAt && dayKey(x.dueAt, zone) === iso).length,
        };
      }),
    };
  });
  return { days, rows, more: techs.length === MAX_TECHNICIANS };
}

export type AgendaItem = { time: Date; kind: string; title: string; href: string };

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
    ...tasks.rows.filter((t) => t.dueAt && t.dueAt >= from && t.dueAt < to).map((t) => ({ time: t.dueAt!, kind: `${t.module === "Activity" ? "Activity" : "Task"} due`, title: t.title, href: t.href })),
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
