// Project resource view: for each person, the open project work they own (task count and the
// estimate still to do, by percent complete) against the time they have logged. Only projects
// the viewer may see are counted.
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { dayIsOver } from "@/lib/tasks/progress";
import { zoneOf } from "@/lib/time";
import { LIVE_TASK } from "./trash";
import { projectWhereFor } from "./service";

export type ResourceRow = { userId: string; name: string; projects: number; openTasks: number; remainingHours: number; loggedMinutes: number; overdueTasks: number };

const OPEN = ["OPEN", "IN_PROGRESS", "ON_HOLD"] as const;

/** Remaining hours of a task: its estimate less the share already done. */
export const remainingHours = (t: { estimatedHours: number | null; percent: number }) => ((t.estimatedHours ?? 0) * (100 - Math.min(Math.max(t.percent, 0), 100))) / 100;

export async function resourceLoad(user: CurrentUser, opts: { projectId?: string } = {}, now = new Date()) {
  const scope = projectWhereFor(user, "view");
  if (!scope) return [];
  const projectWhere = { AND: [scope, { isDeleted: false }, opts.projectId ? { id: opts.projectId } : { status: { statusType: "PENDING" as const } }] };
  const zone = zoneOf(user);
  const [tasks, time, members] = await Promise.all([
    db.projectTask.findMany({ where: { project: projectWhere, ...LIVE_TASK, status: { in: [...OPEN] }, ownerId: { not: null } }, select: { ownerId: true, projectId: true, estimatedHours: true, percent: true, dueDate: true } }),
    db.timeEntry.groupBy({ by: ["technicianId"], where: { project: projectWhere, technicianId: { not: null } }, _sum: { minutes: true } }),
    db.projectMember.findMany({ where: { project: projectWhere }, select: { userId: true, projectId: true, user: { select: { name: true } } } }),
  ]);
  const people = new Map<string, ResourceRow & { projectIds: Set<string> }>();
  const row = (id: string, name: string) => {
    if (!people.has(id)) people.set(id, { userId: id, name, projects: 0, openTasks: 0, remainingHours: 0, loggedMinutes: 0, overdueTasks: 0, projectIds: new Set() });
    return people.get(id)!;
  };
  for (const m of members) row(m.userId, m.user.name).projectIds.add(m.projectId);
  const names = new Map(members.map((m) => [m.userId, m.user.name]));
  const missing = [...new Set([...tasks.map((t) => t.ownerId!), ...time.map((t) => t.technicianId!)])].filter((id) => !names.has(id));
  for (const u of missing.length ? await db.user.findMany({ where: { id: { in: missing } }, select: { id: true, name: true } }) : []) names.set(u.id, u.name);
  for (const t of tasks) {
    const r = row(t.ownerId!, names.get(t.ownerId!) ?? "Unknown");
    r.openTasks += 1;
    r.remainingHours += remainingHours(t);
    if (t.dueDate && dayIsOver(t.dueDate, now, zone)) r.overdueTasks += 1;
    r.projectIds.add(t.projectId);
  }
  for (const t of time) row(t.technicianId!, names.get(t.technicianId!) ?? "Unknown").loggedMinutes += t._sum.minutes ?? 0;
  return [...people.values()]
    .map(({ projectIds, ...r }) => ({ ...r, projects: projectIds.size, remainingHours: Math.round(r.remainingHours * 10) / 10 }))
    .sort((a, b) => b.remainingHours - a.remainingHours || a.name.localeCompare(b.name));
}
