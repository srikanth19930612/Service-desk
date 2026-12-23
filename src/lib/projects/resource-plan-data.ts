// Phase 150: the data of a project's resource timeline. Only the tasks the viewer sees of the
// project count (a role limited to its own tasks sees only those), and the working time is the
// project site's calendar, or the default one.
import type { ScopedUser } from "@/lib/requests/scope";
import { db } from "@/lib/db";
import { LIVE_TASK } from "./trash";
import { loadCalendar } from "@/lib/requests/calendar";
import { dayBounds, DONE_STATUSES, MAX_MEMBERS, planRows, resourceWindow } from "./resource-plan";
import { projectAccess, seesTask } from "./service";

export type ResourceParams = { zoom?: unknown; on?: unknown; members?: string[]; unassigned?: boolean };

export async function resourcePlan(user: ScopedUser, projectId: string, params: ResourceParams, ctx: { zone: string; first: number; now: Date }) {
  const access = await projectAccess(user, projectId);
  if (!access) return null;
  const project = await db.project.findUniqueOrThrow({
    where: { id: projectId },
    select: {
      siteId: true,
      members: { select: { user: { select: { id: true, name: true } } }, orderBy: [{ role: { sortOrder: "asc" } }, { user: { name: "asc" } }] },
      tasks: {
        where: { status: { notIn: [...DONE_STATUSES] }, ...LIVE_TASK },
        orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }],
        include: {
          owner: { select: { name: true } },
          milestone: { select: { title: true, ownerId: true } },
          priority: { select: { name: true, color: true } },
          taskType: { select: { name: true } },
        },
      },
    },
  });
  const cal = await loadCalendar(project.siteId);
  const win = resourceWindow(params.zoom, params.on, { ...ctx, cal });
  // Placed by the bounds of their days for the viewer; `days` keeps the dates to print.
  const tasks = project.tasks.filter((t) => seesTask(access, user.id, t)).map((t) => ({ ...t, ...dayBounds(t, ctx.zone), days: { start: t.startDate, due: t.dueDate } }));
  const members = project.members.map((m) => m.user);
  // The members asked for (ten at most), else every member and anyone else owning a task here.
  const chosen = (params.members ?? []).filter((id) => members.some((m) => m.id === id)).slice(0, MAX_MEMBERS);
  const others = [...new Map(tasks.filter((t) => t.ownerId && !members.some((m) => m.id === t.ownerId)).map((t) => [t.ownerId!, { id: t.ownerId!, name: `${t.owner?.name ?? "Someone"} (not a member)` }])).values()];
  const people = chosen.length ? members.filter((m) => chosen.includes(m.id)) : [...members, ...others];
  return { win, cal, members, chosen, rows: planRows(tasks, people, win, cal, { unassigned: Boolean(params.unassigned) }) };
}
