// Phase 149: a move on the project task board, checked as the board offers it: an active
// priority, a member of the project as owner, and (for a role that sees only its own tasks)
// never a card handed to someone else. Then the task's own save.
import { db } from "@/lib/db";
import { LIVE_TASK } from "./trash";
import type { ScopedUser } from "@/lib/requests/scope";
import { boardGroup, moveInput, UNASSIGNED } from "./board";
import { ProjectError, projectAccess, saveTask, seesTask } from "./service";

export async function moveBoardTask(user: ScopedUser & { name: string }, projectId: string, taskId: string, group: string, value: string | null) {
  const g = boardGroup(group);
  const access = await projectAccess(user, projectId);
  const t = await db.projectTask.findFirst({ where: { id: taskId, projectId, ...LIVE_TASK }, select: { percent: true, ownerId: true, milestone: { select: { ownerId: true } } } });
  if (!access?.tasks.edit || !t || !seesTask(access, user.id, t)) throw new ProjectError("You cannot change this task.");
  const input = value ? moveInput(g, value, t) : null;
  if (!input || !value) throw new ProjectError("Choose where to move the task.");
  if (value !== UNASSIGNED && g === "priority" && !(await db.priority.findFirst({ where: { id: value, isActive: true }, select: { id: true } }))) throw new ProjectError("Choose an active priority.");
  if (value !== UNASSIGNED && g === "owner" && !(await db.projectMember.findFirst({ where: { projectId, userId: value, isActive: true }, select: { userId: true } }))) {
    throw new ProjectError("Choose an active member of the project.");
  }
  // The task must stay among the ones this person sees.
  if ("ownerId" in input && !seesTask(access, user.id, { ownerId: input.ownerId ?? null, milestone: t.milestone })) throw new ProjectError("You cannot hand this task to someone else.");
  return saveTask(projectId, taskId, input, { id: user.id, name: user.name, type: "user" });
}
