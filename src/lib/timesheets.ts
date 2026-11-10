// Weekly timesheets: time logged by one technician, from request worklogs (by start time)
// and time entries on problems, changes, releases and projects (by logged time), per record
// and day in the desk's time zone. Running timers are left out until they stop.
//
// Anyone sees their own timesheet. Seeing someone else's needs "all" access to reports. Even
// then, a row only names a record the viewer can open; the rest are added up in one row
// without titles.
import { DateTime } from "luxon";
import type { CurrentUser } from "@/lib/auth/user-context";
import { changeWhereFor } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { scopeFor } from "@/lib/permissions";
import { problemWhereFor } from "@/lib/problems/scope";
import { projectWhereFor } from "@/lib/projects/service";
import { releaseWhereFor } from "@/lib/releases/scope";
import { formatRef } from "@/lib/requests/ref";
import { requestWhereFor } from "@/lib/requests/scope";
import { getSetting } from "@/lib/settings";

export type TimesheetRow = { key: string; module: string; ref: string; title: string; href: string; minutes: number[]; total: number };

export const canSeeOthers = (viewer: CurrentUser) => scopeFor(viewer.grants, "reports", "view") === "ALL";

export class TimesheetError extends Error {}

export async function timesheet(viewer: CurrentUser, technicianId: string, start: DateTime) {
  if (technicianId !== viewer.id && !canSeeOthers(viewer)) throw new TimesheetError("You can only see your own timesheet.");
  const zone = start.zoneName ?? "UTC";
  const from = start.toJSDate();
  const to = start.plus({ days: 7 }).toJSDate();
  const dayIndex = (d: Date) => Math.floor(DateTime.fromJSDate(d, { zone }).startOf("day").diff(start, "days").days + 1e-9);

  const [settings, itsm, ops, worklogs, entries] = await Promise.all([
    getSetting("requests"),
    getSetting("itsm"),
    getSetting("operations"),
    db.worklog.findMany({
      where: { technicianId, endedAt: { not: null }, startedAt: { gte: from, lt: to } },
      select: { minutes: true, startedAt: true, request: { select: { id: true, number: true, kind: true, subject: true } } },
    }),
    db.timeEntry.findMany({
      where: { technicianId, loggedAt: { gte: from, lt: to } },
      select: {
        minutes: true,
        loggedAt: true,
        problem: { select: { id: true, number: true, title: true } },
        change: { select: { id: true, number: true, title: true } },
        release: { select: { id: true, number: true, title: true } },
        project: { select: { id: true, number: true, title: true } },
      },
    }),
  ]);

  // Which of these records may the viewer open? One query per module, within their scope.
  const visible = async <T extends { id: string }>(ids: string[], find: (where: object) => Promise<T[]>, scope: object | null) =>
    new Set(ids.length && scope ? (await find({ AND: [scope, { id: { in: ids } }] })).map((r) => r.id) : []);
  const ids = (k: "problem" | "change" | "release" | "project") => [...new Set(entries.flatMap((e) => (e[k] ? [e[k]!.id] : [])))];
  const [okReq, okPrb, okChg, okRel, okPrj] = await Promise.all([
    visible([...new Set(worklogs.map((w) => w.request.id))], (where) => db.request.findMany({ where, select: { id: true } }), requestWhereFor(viewer, "view")),
    visible(ids("problem"), (where) => db.problem.findMany({ where, select: { id: true } }), problemWhereFor(viewer, "view")),
    visible(ids("change"), (where) => db.change.findMany({ where, select: { id: true } }), changeWhereFor(viewer, "view")),
    visible(ids("release"), (where) => db.release.findMany({ where, select: { id: true } }), releaseWhereFor(viewer, "view")),
    visible(ids("project"), (where) => db.project.findMany({ where, select: { id: true } }), projectWhereFor(viewer, "view")),
  ]);

  const rows = new Map<string, TimesheetRow>();
  const hidden = Array(7).fill(0) as number[];
  const add = (row: Omit<TimesheetRow, "minutes" | "total"> | null, at: Date, minutes: number) => {
    const i = dayIndex(at);
    if (i < 0 || i > 6) return;
    if (!row) {
      hidden[i] += minutes;
      return;
    }
    const r = rows.get(row.key) ?? { ...row, minutes: Array(7).fill(0), total: 0 };
    r.minutes[i] += minutes;
    r.total += minutes;
    rows.set(row.key, r);
  };
  for (const w of worklogs) {
    const r = w.request;
    add(okReq.has(r.id) ? { key: `r:${r.id}`, module: "Request", ref: formatRef(r, settings), title: r.subject, href: `/requests/${r.number}` } : null, w.startedAt, w.minutes);
  }
  for (const e of entries) {
    const row = e.problem
      ? okPrb.has(e.problem.id) && { key: `p:${e.problem.id}`, module: "Problem", ref: `${itsm.problemPrefix}${e.problem.number}`, title: e.problem.title, href: `/problems/${e.problem.number}` }
      : e.change
        ? okChg.has(e.change.id) && { key: `c:${e.change.id}`, module: "Change", ref: `${itsm.changePrefix}${e.change.number}`, title: e.change.title, href: `/changes/${e.change.number}` }
        : e.release
          ? okRel.has(e.release.id) && { key: `l:${e.release.id}`, module: "Release", ref: `${itsm.releasePrefix}${e.release.number}`, title: e.release.title, href: `/releases/${e.release.number}` }
          : e.project
            ? okPrj.has(e.project.id) && { key: `j:${e.project.id}`, module: "Project", ref: `${ops.projectPrefix}${e.project.number}`, title: e.project.title, href: `/projects/${e.project.id}` }
            : null;
    add(row || null, e.loggedAt, e.minutes);
  }
  const list = [...rows.values()].sort((a, b) => b.total - a.total || a.ref.localeCompare(b.ref));
  const perDay = Array.from({ length: 7 }, (_, i) => list.reduce((n, r) => n + r.minutes[i], 0) + hidden[i]);
  return { rows: list, hidden, perDay, total: perDay.reduce((a, b) => a + b, 0) };
}
