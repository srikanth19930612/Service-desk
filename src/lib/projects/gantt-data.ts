// Phase 145: what the Project Gantt chart shows a person. The projects come from the same scope
// as the list; inside each, milestones and tasks are cut to what the person's project role lets
// them see (a role limited to its own milestones or tasks sees only those), as on the project.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { LIVE_MILESTONE, LIVE_TASK } from "./trash";
import type { ScopedUser } from "@/lib/requests/scope";
import { projectAccess, projectProgress, projectWhereFor, seesMilestone, seesTask, type ProjectAccess } from "./service";

export const GANTT_VIEWS = { all: "All projects", open: "Open projects", mine: "My projects", closed: "Closed projects" } as const;
export type GanttView = keyof typeof GANTT_VIEWS;
/** The most projects one chart draws; the page says when there are more. */
export const GANTT_PROJECT_CAP = 100;

const person = { select: { name: true } } as const;
const statusSel = { select: { name: true, color: true, statusType: true } } as const;
const prioritySel = { select: { name: true, color: true } } as const;

export function ganttViewWhere(view: GanttView, userId: string): Prisma.ProjectWhereInput {
  if (view === "open") return { status: { statusType: "PENDING" } };
  if (view === "closed") return { status: { statusType: "COMPLETED" } };
  if (view === "mine") return { OR: [{ ownerId: userId }, { members: { some: { userId, isActive: true } } }] };
  return {};
}

const projectInclude = {
  owner: person,
  status: statusSel,
  priority: prioritySel,
  milestones: { where: LIVE_MILESTONE, orderBy: [{ sortOrder: "asc" }, { startDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], include: { owner: person, status: statusSel, priority: prioritySel } },
  tasks: { where: LIVE_TASK, orderBy: [{ sortOrder: "asc" }, { startDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }], include: { owner: person, priority: prioritySel, milestone: { select: { ownerId: true } } } },
} satisfies Prisma.ProjectInclude;

type Loaded = Prisma.ProjectGetPayload<{ include: typeof projectInclude }>;
export type GanttProject = Omit<Loaded, "milestones" | "tasks"> & {
  access: ProjectAccess;
  percent: number;
  milestones: (Loaded["milestones"][number] & { percent: number })[];
  tasks: Loaded["tasks"];
};

/**
 * The projects of a view (optionally only the chosen ones) with the milestones and tasks the
 * person may see. `more` counts the projects past the cap.
 */
export async function ganttProjects(user: ScopedUser, opts: { view: GanttView; projectIds?: string[] }): Promise<{ projects: GanttProject[]; total: number; more: number; choices: { id: string; number: number; title: string }[] }> {
  const scope = projectWhereFor(user, "view");
  if (!scope) return { projects: [], total: 0, more: 0, choices: [] };
  const base: Prisma.ProjectWhereInput = { AND: [scope, ganttViewWhere(opts.view, user.id)] };
  const where: Prisma.ProjectWhereInput = opts.projectIds?.length ? { AND: [base, { id: { in: opts.projectIds } }] } : base;
  const order: Prisma.ProjectOrderByWithRelationInput[] = [{ number: "desc" }];
  const [rows, total, choices] = await Promise.all([
    db.project.findMany({ where, orderBy: order, take: GANTT_PROJECT_CAP, include: projectInclude }),
    db.project.count({ where }),
    db.project.findMany({ where: base, orderBy: order, take: 500, select: { id: true, number: true, title: true } }),
  ]);
  const projects: GanttProject[] = [];
  for (const p of rows) {
    const access = await projectAccess(user, p.id);
    if (!access) continue;
    const milestones = p.milestones.filter((m) => seesMilestone(access, user.id, m));
    const tasks = p.tasks.filter((t) => seesTask(access, user.id, t));
    projects.push({
      ...p,
      access,
      // The manager's own figure when given, else the tasks' progress (all of them: it is the project's).
      percent: p.percentComplete ?? projectProgress(p.tasks),
      milestones: milestones.map((m) => {
        const own = p.tasks.filter((t) => t.milestoneId === m.id);
        return { ...m, percent: m.done ? 100 : projectProgress(own) };
      }),
      tasks,
    });
  }
  return { projects, total, more: Math.max(total - rows.length, 0), choices };
}
