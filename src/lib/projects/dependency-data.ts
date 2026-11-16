// Phase 177: what a project's task dependency diagram shows, for one person: the milestones and
// tasks their project role lets them see, and the dependencies between those tasks. Server only.
import { db } from "@/lib/db";
import { LIVE_MILESTONE, LIVE_TASK } from "./trash";
import type { ScopedUser } from "@/lib/requests/scope";
import { dependencyGraph, type Graph } from "./dependency-graph";
import { projectAccess, projectRef, seesMilestone, seesTask } from "./service";

export async function projectDependencies(user: ScopedUser, projectId: string): Promise<{ ref: string; title: string; graph: Graph } | null> {
  const access = await projectAccess(user, projectId);
  if (!access) return null;
  const p = await db.project.findUnique({
    where: { id: projectId },
    select: {
      number: true,
      title: true,
      status: { select: { statusType: true } },
      milestones: { where: LIVE_MILESTONE, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, title: true, done: true, ownerId: true } },
      tasks: {
        where: LIVE_TASK,
        orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, title: true, status: true, ownerId: true, milestoneId: true, milestone: { select: { ownerId: true } } },
      },
    },
  });
  if (!p) return null;
  const milestones = p.milestones.filter((m) => seesMilestone(access, user.id, m));
  const tasks = p.tasks.filter((t) => seesTask(access, user.id, t));
  const links = await db.projectTaskLink.findMany({ where: { taskId: { in: tasks.map((t) => t.id) } }, select: { taskId: true, dependsOnId: true } });
  const shownMilestones = new Set(milestones.map((m) => m.id));
  const graph = dependencyGraph(
    { title: p.title, done: p.status.statusType === "COMPLETED" },
    milestones.map((m) => ({ id: m.id, title: m.title, done: m.done })),
    // A task of a milestone the person does not see hangs from the project.
    tasks.map((t) => ({ id: t.id, title: t.title, milestoneId: t.milestoneId && shownMilestones.has(t.milestoneId) ? t.milestoneId : null, done: t.status === "COMPLETED" || t.status === "CANCELED" })),
    links,
  );
  return { ref: await projectRef(p.number), title: p.title, graph };
}
