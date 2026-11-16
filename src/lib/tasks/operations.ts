// What can be done from a task's own page: Close, Pick up, Delete, the tasks it waits on, and
// time logged on it. Each goes through the record's own task and time code (closure rules,
// the record's history, the task rules) after the same checks the record's Tasks tab makes:
// request tasks need the request's edit right; problem, change and release tasks the
// record's edit right (and its stage rights); project tasks the project role's task rights.
import type { TaskStatus } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { deleteTask as deleteProjectTask, projectAccess, saveTask as saveProjectTask, seesMilestone, seesTask } from "@/lib/projects/service";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { addWorklog, deleteTask as deleteRequestTask, saveTask as saveRequestTask } from "@/lib/requests/service-extras";
import { oneRequestWhere } from "@/lib/requests/scope";
import { ownerPathFor } from "@/lib/work/access";
import { addLog, deleteTask as deleteWorkTask, setTaskStatus, updateTask, type Owner } from "@/lib/work/items";
import { taskContext, type TaskContext, type TaskPageKind } from "./context";

export class TaskActionError extends Error {}

const actorOf = (u: CurrentUser) => ({ id: u.id, name: u.name, type: "user" as const });
const workOwner = (ctx: TaskContext): Owner => ({ kind: ctx.parentKind as Owner["kind"], id: ctx.parentId });

/** May this person change the task (and delete it)? The record's own Tasks tab rules. */
export async function taskRights(user: CurrentUser, ctx: TaskContext) {
  if (ctx.kind === "request") {
    const where = oneRequestWhere(user, "edit", ctx.parentId);
    const ok = where ? (await db.request.count({ where })) > 0 : false;
    return { canEdit: ok, canDelete: ok };
  }
  if (ctx.kind === "work") {
    const ok = Boolean(await ownerPathFor(user, workOwner(ctx), "edit"));
    return { canEdit: ok, canDelete: ok };
  }
  const access = await projectAccess(user, ctx.parentId);
  const sees = Boolean(access && seesTask(access, user.id, ctx.row as { ownerId: string | null; milestone?: { ownerId: string | null } | null }));
  return { canEdit: Boolean(access?.tasks.edit && sees), canDelete: Boolean(access?.tasks.delete && sees) };
}

/** The task when this person may change it; refuses otherwise. */
async function editable(user: CurrentUser, kind: TaskPageKind, id: string, need: "edit" | "delete" = "edit") {
  const ctx = await taskContext(user, kind, id);
  if (!ctx) throw new TaskActionError("That task is not available.");
  const rights = await taskRights(user, ctx);
  if (!(need === "edit" ? rights.canEdit : rights.canDelete)) throw new TaskActionError("You cannot change this task.");
  return ctx;
}

type ProjectRow = { title: string; description: string | null; milestoneId: string | null; ownerId: string | null; startDate: Date | null; dueDate: Date | null; percent: number; estimatedHours: number | null; priorityId: string | null; taskTypeId: string | null; groupId: string | null; actualStart: Date | null; actualEnd: Date | null; additionalCost: unknown; notifyBeforeMinutes: number | null; notifyBeforeEndMinutes: number | null };

/** The project task form's full input from the row, with a change: the form resets what it leaves out. */
const projectInput = (t: ProjectRow, change: { ownerId?: string | null; percent?: number; priorityId?: string | null; milestoneId?: string | null }) => ({
  title: t.title,
  description: t.description,
  milestoneId: t.milestoneId,
  ownerId: t.ownerId,
  startDate: t.startDate,
  dueDate: t.dueDate,
  percent: t.percent,
  estimatedHours: t.estimatedHours,
  priorityId: t.priorityId,
  taskTypeId: t.taskTypeId,
  groupId: t.groupId,
  actualStart: t.actualStart,
  actualEnd: t.actualEnd,
  additionalCost: t.additionalCost === null || t.additionalCost === undefined ? null : String(t.additionalCost),
  notifyBeforeMinutes: t.notifyBeforeMinutes,
  notifyBeforeEndMinutes: t.notifyBeforeEndMinutes,
  ...change,
});

/** Close: the task completed, through the record's task code (closure rules apply). */
export async function closeTask(user: CurrentUser, kind: TaskPageKind, id: string) {
  const ctx = await editable(user, kind, id);
  if (kind === "request") await saveRequestTask(ctx.parentId, id, { title: ctx.row.title, status: "COMPLETED" }, actorOf(user));
  else if (kind === "work") await setTaskStatus(workOwner(ctx), id, "COMPLETED", actorOf(user));
  else await saveProjectTask(ctx.parentId, id, projectInput(ctx.row as ProjectRow, { percent: 100 }), actorOf(user));
}

/** Pick up: the task becomes the person's own. */
export async function pickUpTask(user: CurrentUser, kind: TaskPageKind, id: string) {
  const ctx = await editable(user, kind, id);
  if (kind === "request") await saveRequestTask(ctx.parentId, id, { title: ctx.row.title, ownerId: user.id }, actorOf(user));
  else if (kind === "work") await updateTask(workOwner(ctx), id, { title: ctx.row.title, ownerId: user.id }, actorOf(user));
  else await saveProjectTask(ctx.parentId, id, projectInput(ctx.row as ProjectRow, { ownerId: user.id }), actorOf(user));
}

/**
 * A change made by moving the task's card on the Activities board: its status, priority or
 * owner, through the record's own task code (closure rules and the record's history apply).
 * A project task's status follows its % complete, so it can only be moved to Open (0%) or
 * Closed (100%).
 */
export async function changeTask(user: CurrentUser, kind: TaskPageKind, id: string, change: { status?: TaskStatus; priorityId?: string | null; ownerId?: string | null }) {
  const ctx = await editable(user, kind, id);
  if (kind === "request") {
    await saveRequestTask(ctx.parentId, id, { title: ctx.row.title, ...change }, actorOf(user));
    return;
  }
  if (kind === "work") {
    if (change.status) await setTaskStatus(workOwner(ctx), id, change.status, actorOf(user));
    else await updateTask(workOwner(ctx), id, { title: ctx.row.title, ...change }, actorOf(user));
    return;
  }
  const row = ctx.row as ProjectRow & { status: TaskStatus };
  if (change.status) {
    if (change.status === row.status) return;
    const percent = change.status === "COMPLETED" ? 100 : change.status === "OPEN" ? 0 : null;
    if (percent === null) throw new TaskActionError("A project task's status follows its % complete: set it on the task.");
    await saveProjectTask(ctx.parentId, id, projectInput(row, { percent }), actorOf(user));
    return;
  }
  await saveProjectTask(ctx.parentId, id, projectInput(row, change), actorOf(user));
}

/**
 * Phase 182: a project task moved to another of its project's milestones, or out of any (null),
 * as its form would: the milestone must be one the person sees, and the task must stay among
 * the ones they see (someone limited to their own milestones keeps it under one of them).
 */
export async function setProjectTaskMilestone(user: CurrentUser, id: string, milestoneId: string | null) {
  const ctx = await editable(user, "project", id);
  const access = await projectAccess(user, ctx.parentId);
  const m = milestoneId ? await db.projectMilestone.findFirst({ where: { id: milestoneId, projectId: ctx.parentId, ...LIVE_MILESTONE }, select: { id: true, ownerId: true } }) : null;
  if (!access || (milestoneId && (!m || !seesMilestone(access, user.id, m)))) throw new TaskActionError("Choose a milestone of this project.");
  const row = ctx.row as ProjectRow;
  if (!seesTask(access, user.id, { ownerId: row.ownerId, milestone: m })) throw new TaskActionError("You cannot move this task out of your milestones.");
  if (row.milestoneId === (m?.id ?? null)) return;
  await saveProjectTask(ctx.parentId, id, projectInput(row, { milestoneId: m?.id ?? null }), actorOf(user));
}

/** Delete: comments and links go with it; time logged on it stays on the record. Returns where to go. */
export async function deleteTaskFromPage(user: CurrentUser, kind: TaskPageKind, id: string) {
  const ctx = await editable(user, kind, id, "delete");
  if (kind === "request") await deleteRequestTask(ctx.parentId, id, actorOf(user));
  else if (kind === "work") await deleteWorkTask(workOwner(ctx), id, actorOf(user));
  else await deleteProjectTask(ctx.parentId, id, actorOf(user));
  return ctx.parent.url.replace(/^https?:\/\/[^/]+/, "");
}

const MAX_NODES = 500;

/** The tasks a task waits on, transitively; capped. */
async function reachable(kind: TaskPageKind, from: string) {
  const seen = new Set<string>([from]);
  const queue = [from];
  while (queue.length && seen.size < MAX_NODES) {
    const id = queue.shift()!;
    const next =
      kind === "request"
        ? await db.requestTaskLink.findMany({ where: { taskId: id }, select: { dependsOnId: true } })
        : kind === "project"
          ? await db.projectTaskLink.findMany({ where: { taskId: id }, select: { dependsOnId: true } })
          : await db.workTaskLink.findMany({ where: { taskId: id }, select: { dependsOnId: true } });
    for (const n of next) {
      if (seen.has(n.dependsOnId)) continue;
      seen.add(n.dependsOnId);
      queue.push(n.dependsOnId);
    }
  }
  return seen;
}

/** The record a task of this table belongs to (to keep links inside one record). */
async function parentKey(kind: TaskPageKind, id: string) {
  if (kind === "request") return (await db.requestTask.findUnique({ where: { id }, select: { requestId: true } }))?.requestId ?? null;
  if (kind === "project") return (await db.projectTask.findUnique({ where: { id, ...LIVE_TASK }, select: { projectId: true } }))?.projectId ?? null;
  const t = await db.workTask.findUnique({ where: { id }, select: { problemId: true, changeId: true, releaseId: true } });
  return t ? (t.problemId ?? t.changeId ?? t.releaseId) : null;
}

/** The task waits on another task of the same record; refuses itself, other records and loops. */
export async function addTaskLink(user: CurrentUser, kind: TaskPageKind, id: string, dependsOnId: string) {
  const ctx = await editable(user, kind, id);
  if (dependsOnId === id) throw new TaskActionError("A task cannot wait on itself.");
  if ((await parentKey(kind, dependsOnId)) !== ctx.parentId) throw new TaskActionError("Choose a task of the same record.");
  if ((await reachable(kind, dependsOnId)).has(id)) throw new TaskActionError("That would make the tasks wait on each other.");
  const data = { taskId: id, dependsOnId };
  if (kind === "request") await db.requestTaskLink.upsert({ where: { taskId_dependsOnId: data }, update: {}, create: data });
  else if (kind === "project") await db.projectTaskLink.upsert({ where: { taskId_dependsOnId: data }, update: {}, create: data });
  else await db.workTaskLink.upsert({ where: { taskId_dependsOnId: data }, update: {}, create: data });
}

export async function removeTaskLink(user: CurrentUser, kind: TaskPageKind, id: string, dependsOnId: string) {
  await editable(user, kind, id);
  const where = { taskId: id, dependsOnId };
  if (kind === "request") await db.requestTaskLink.deleteMany({ where });
  else if (kind === "project") await db.projectTaskLink.deleteMany({ where });
  else await db.workTaskLink.deleteMany({ where });
}

/** Time spent on the task, through the record's own time code (it counts on the record too). */
export async function logTaskTime(user: CurrentUser, kind: TaskPageKind, id: string, input: { minutes: number; description: string | null; typeId: string | null; otherCharges: string | number }) {
  const ctx = await editable(user, kind, id);
  if (kind === "request") {
    await addWorklog(ctx.parentId, { minutes: input.minutes, description: input.description, worklogTypeId: input.typeId, otherCharges: input.otherCharges }, actorOf(user), { requestTaskId: id });
  } else {
    await addLog(kind === "project" ? { kind: "project", id: ctx.parentId } : workOwner(ctx), { minutes: input.minutes, description: input.description, typeId: input.typeId, otherCharges: input.otherCharges }, actorOf(user), { taskId: id });
  }
}

/** The task's links both ways, and the other tasks of the record it could wait on. */
export async function taskLinks(kind: TaskPageKind, ctx: TaskContext) {
  const pick = { select: { id: true, title: true, status: true, owner: { select: { name: true } } } } as const;
  if (kind === "request") {
    const [waitsOn, dependents, others] = await Promise.all([
      db.requestTaskLink.findMany({ where: { taskId: ctx.id }, select: { dependsOn: pick } }),
      db.requestTaskLink.findMany({ where: { dependsOnId: ctx.id }, select: { task: pick } }),
      db.requestTask.findMany({ where: { requestId: ctx.parentId, NOT: { id: ctx.id } }, orderBy: { sortOrder: "asc" }, select: { id: true, title: true } }),
    ]);
    return { waitsOn: waitsOn.map((l) => l.dependsOn), dependents: dependents.map((l) => l.task), others };
  }
  if (kind === "project") {
    const [waitsOn, dependents, others] = await Promise.all([
      db.projectTaskLink.findMany({ where: { taskId: ctx.id }, select: { dependsOn: pick } }),
      db.projectTaskLink.findMany({ where: { dependsOnId: ctx.id }, select: { task: pick } }),
      db.projectTask.findMany({ where: { projectId: ctx.parentId, NOT: { id: ctx.id }, ...LIVE_TASK }, orderBy: { sortOrder: "asc" }, select: { id: true, title: true } }),
    ]);
    return { waitsOn: waitsOn.map((l) => l.dependsOn), dependents: dependents.map((l) => l.task), others };
  }
  const column = ctx.parentKind === "problem" ? "problemId" : ctx.parentKind === "change" ? "changeId" : "releaseId";
  const [waitsOn, dependents, others] = await Promise.all([
    db.workTaskLink.findMany({ where: { taskId: ctx.id }, select: { dependsOn: pick } }),
    db.workTaskLink.findMany({ where: { dependsOnId: ctx.id }, select: { task: pick } }),
    db.workTask.findMany({ where: { [column]: ctx.parentId, NOT: { id: ctx.id } }, orderBy: { sortOrder: "asc" }, select: { id: true, title: true } }),
  ]);
  return { waitsOn: waitsOn.map((l) => l.dependsOn), dependents: dependents.map((l) => l.task), others };
}

/** Time logged on the task. */
export async function taskTime(kind: TaskPageKind, id: string) {
  const rows =
    kind === "request"
      ? (await db.worklog.findMany({ where: { requestTaskId: id }, orderBy: { startedAt: "desc" }, include: { technician: { select: { name: true } } } })).map((w) => ({ id: w.id, minutes: w.minutes, cost: Number(w.cost), other: Number(w.otherCharges), description: w.description, who: w.technician.name, at: w.startedAt }))
      : (await db.timeEntry.findMany({ where: kind === "project" ? { projectTaskId: id } : { workTaskId: id }, orderBy: { createdAt: "desc" }, include: { technician: { select: { name: true } } } })).map((t) => ({ id: t.id, minutes: t.minutes, cost: Number(t.cost ?? 0), other: Number(t.otherCharges ?? 0), description: t.description, who: t.technician?.name ?? "—", at: t.createdAt }));
  return { rows, minutes: rows.reduce((n, r) => n + r.minutes, 0), labour: rows.reduce((n, r) => n + r.cost, 0), other: rows.reduce((n, r) => n + r.other, 0) };
}

/** The person's running timer on the task, if any. */
export function runningTimer(kind: TaskPageKind, id: string, userId: string) {
  return db.taskTimer.findUnique({ where: { kind_taskId_userId: { kind, taskId: id, userId } } });
}

/** Start timer: one running timer per person per task, for whoever may log time on it. */
export async function startTaskTimer(user: CurrentUser, kind: TaskPageKind, id: string, now = new Date()) {
  await editable(user, kind, id);
  const created = await db.taskTimer.createMany({ data: [{ kind, taskId: id, userId: user.id, startedAt: now }], skipDuplicates: true });
  if (!created.count) throw new TaskActionError("Your timer is already running on this task.");
}

/**
 * Stop timer: the time since it started (a minute at least) is logged on the task like the
 * Worklogs form does. The timer is taken first, so a double click logs once; if logging
 * fails it is put back.
 */
export async function stopTaskTimer(user: CurrentUser, kind: TaskPageKind, id: string, now = new Date()) {
  const timer = await runningTimer(kind, id, user.id);
  if (!timer) throw new TaskActionError("No timer of yours is running on this task.");
  const taken = await db.taskTimer.deleteMany({ where: { id: timer.id } });
  if (taken.count !== 1) throw new TaskActionError("No timer of yours is running on this task.");
  const minutes = Math.max(1, Math.round((now.getTime() - timer.startedAt.getTime()) / 60_000));
  try {
    await logTaskTime(user, kind, id, { minutes, description: "Timer", typeId: null, otherCharges: 0 });
  } catch (err) {
    await db.taskTimer.create({ data: { kind, taskId: id, userId: user.id, startedAt: timer.startedAt } });
    throw err;
  }
  return minutes;
}
