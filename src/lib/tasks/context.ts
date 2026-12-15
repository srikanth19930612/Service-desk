// A task's own page (/tasks/<kind>/<id>) and its comments. Tasks live in three tables: request
// tasks, the tasks of problems, changes and releases ("work"), and project tasks. A task is
// open to whoever may view the record it belongs to (project tasks: also the project role's
// view of tasks); comments are for technicians only. Authors change their own comments, and
// people who may edit the record change any.
//
// The comment rules of Setup > Notification rules > Task tell the task's owner of comments
// added, edited, deleted, replied to and replies edited, never of their own.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import type { CurrentUser } from "@/lib/auth/user-context";
import { oneChangeWhere } from "@/lib/changes/scope";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { oneProblemWhere } from "@/lib/problems/scope";
import { projectAccess, seesTask } from "@/lib/projects/service";
import { LIVE_TASK } from "@/lib/projects/trash";
import { oneReleaseWhere } from "@/lib/releases/scope";
import { oneRequestWhere } from "@/lib/requests/scope";
import { parentOf, shapeOfProjectTask, shapeOfTask, taskAudit, type TaskKind, type TaskShape } from "./notices";

export const TASK_PAGE_KINDS = ["request", "work", "project"] as const;
export type TaskPageKind = (typeof TASK_PAGE_KINDS)[number];
export const isTaskPageKind = (k: string): k is TaskPageKind => (TASK_PAGE_KINDS as readonly string[]).includes(k);

/** The page of a task. */
export const taskUrl = (kind: TaskPageKind, id: string) => `/tasks/${kind}/${id}`;

const COLUMN = { request: "requestTaskId", work: "workTaskId", project: "projectTaskId" } as const;

export class TaskCommentError extends Error {}

/** May this person see the record? (and edit it, for moderating comments) */
async function recordRights(user: CurrentUser, kind: Exclude<TaskKind, "project">, id: string) {
  const where = (action: string) =>
    kind === "request" ? oneRequestWhere(user, action, id) : kind === "problem" ? oneProblemWhere(user, action, id) : kind === "change" ? oneChangeWhere(user, action, id) : oneReleaseWhere(user, action, id);
  const count = async (action: string) => {
    const w = where(action);
    if (!w) return false;
    if (kind === "request") return (await db.request.count({ where: w as Prisma.RequestWhereInput })) > 0;
    if (kind === "problem") return (await db.problem.count({ where: w as Prisma.ProblemWhereInput })) > 0;
    if (kind === "change") return (await db.change.count({ where: w as Prisma.ChangeWhereInput })) > 0;
    return (await db.release.count({ where: w as Prisma.ReleaseWhereInput })) > 0;
  };
  return (await count("view")) ? { canEdit: await count("edit") } : null;
}

/**
 * The task with the record it belongs to, when this person may see it; null otherwise (the
 * page answers "not found"). Every comment action goes through this too.
 */
export async function taskContext(user: CurrentUser, kind: TaskPageKind, id: string) {
  if (user.userType !== "TECHNICIAN") return null;
  if (kind === "project") {
    // Phase 190: one in its milestone's trash is not found.
    const t = await db.projectTask.findUnique({
      where: { id, ...LIVE_TASK },
      include: {
        owner: { select: { name: true } },
        group: { select: { name: true } },
        priority: { select: { name: true } },
        milestone: { select: { title: true, ownerId: true } },
        // Phase 187: the page's side panel and details.
        taskType: { select: { name: true } },
        template: { select: { name: true } },
      },
    });
    if (!t) return null;
    const access = await projectAccess(user, t.projectId);
    if (!access || !seesTask(access, user.id, t)) return null;
    return { kind, id, row: t, shape: shapeOfProjectTask(t), parentKind: "project" as TaskKind, parentId: t.projectId, parent: await parentOf(db, "project", t.projectId, t.milestoneId), canModerate: access.tasks.edit };
  }
  if (kind === "request") {
    const t = await db.requestTask.findUnique({
      where: { id },
      include: { owner: { select: { name: true } }, group: { select: { name: true } }, priority: { select: { name: true } }, taskType: { select: { name: true } }, template: { select: { name: true } } },
    });
    if (!t) return null;
    const rights = await recordRights(user, "request", t.requestId);
    if (!rights) return null;
    return { kind, id, row: t, shape: shapeOfTask(t), parentKind: "request" as TaskKind, parentId: t.requestId, parent: await parentOf(db, "request", t.requestId), canModerate: rights.canEdit };
  }
  // Phase 198: its task template too, when it was added from one.
  const t = await db.workTask.findUnique({
    where: { id },
    include: { owner: { select: { name: true } }, group: { select: { name: true } }, priority: { select: { name: true } }, taskType: { select: { name: true } }, template: { select: { name: true } } },
  });
  if (!t) return null;
  const parentKind: TaskKind = t.problemId ? "problem" : t.changeId ? "change" : "release";
  const parentId = (t.problemId ?? t.changeId ?? t.releaseId)!;
  const rights = await recordRights(user, parentKind as Exclude<TaskKind, "project">, parentId);
  if (!rights) return null;
  return { kind, id, row: t, shape: shapeOfTask(t), parentKind, parentId, parent: await parentOf(db, parentKind, parentId), canModerate: rights.canEdit };
}

export type TaskContext = NonNullable<Awaited<ReturnType<typeof taskContext>>>;

export const TaskCommentSchema = z.object({ body: z.string().trim().min(1, { error: "Write a comment first." }).max(5000) });

/** The task's thread. Callers check access with taskContext. */
export function taskCommentsFor(kind: TaskPageKind, id: string) {
  return db.taskComment.findMany({
    where: { [COLUMN[kind]]: id, parentId: null },
    orderBy: { createdAt: "asc" },
    take: 500,
    include: { author: { select: { id: true, name: true, avatarVersion: true } }, replies: { orderBy: { createdAt: "asc" }, include: { author: { select: { id: true, name: true, avatarVersion: true } } } } },
  });
}

type CommentEvent = "added" | "edited" | "deleted" | "replied" | "reply.updated";

/** The task's owner hears, unless they wrote it. */
async function tell(ctx: TaskContext, task: TaskShape, event: CommentEvent, body: string, actor: { id: string; name: string }) {
  if (!task.ownerId || task.ownerId === actor.id) return;
  const owner = await db.user.findUnique({ where: { id: task.ownerId }, select: { name: true, email: true, isActive: true } });
  if (!owner?.isActive) return;
  await notifyEvent(
    db,
    `task.comment.${event}`,
    { "task.title": task.title, "task.parent": ctx.parent.label, "comment.body": body, "user.name": owner.name, "actor.name": actor.name },
    [owner.email],
    { entityType: ctx.parent.entity, entityId: ctx.parent.id, link: { label: "Open the task", url: `${appUrl()}${taskUrl(ctx.kind, ctx.id)}?tab=comments` } },
  );
}

export async function addTaskComment(user: CurrentUser, kind: TaskPageKind, id: string, input: z.output<typeof TaskCommentSchema>, parentId: string | null = null) {
  const ctx = await taskContext(user, kind, id);
  if (!ctx) throw new TaskCommentError("That task is not available.");
  let parent: string | null = null;
  if (parentId) {
    // The comment replied to must be on the same task; a reply to a reply joins its comment.
    const p = await db.taskComment.findFirst({ where: { id: parentId, [COLUMN[kind]]: id }, select: { id: true, parentId: true } });
    if (!p) throw new TaskCommentError("That comment no longer exists.");
    parent = p.parentId ?? p.id;
  }
  const comment = await db.taskComment.create({ data: { [COLUMN[kind]]: id, authorId: user.id, parentId: parent, body: input.body } });
  await taskAudit(db, id, user.id, parent ? "task.comment_replied" : "task.comment_added");
  await tell(ctx, ctx.shape, parent ? "replied" : "added", input.body, user);
  return comment;
}

/** The comment, its task and whether this person may change it (its author, or a moderator). */
async function changeable(user: CurrentUser, commentId: string) {
  const c = await db.taskComment.findUnique({ where: { id: commentId } });
  if (!c) throw new TaskCommentError("That comment no longer exists.");
  const kind: TaskPageKind = c.requestTaskId ? "request" : c.workTaskId ? "work" : "project";
  const ctx = await taskContext(user, kind, (c.requestTaskId ?? c.workTaskId ?? c.projectTaskId)!);
  if (!ctx) throw new TaskCommentError("That task is not available.");
  if (c.authorId !== user.id && !ctx.canModerate) throw new TaskCommentError("You can only change your own comments.");
  return { c, ctx };
}

export async function editTaskComment(user: CurrentUser, commentId: string, input: z.output<typeof TaskCommentSchema>) {
  const { c, ctx } = await changeable(user, commentId);
  await db.taskComment.update({ where: { id: c.id }, data: { body: input.body, editedAt: new Date() } });
  await taskAudit(db, ctx.id, user.id, "task.comment_edited");
  await tell(ctx, ctx.shape, c.parentId ? "reply.updated" : "edited", input.body, user);
  return ctx;
}

/** Deletes a comment and its replies. */
export async function deleteTaskComment(user: CurrentUser, commentId: string) {
  const { c, ctx } = await changeable(user, commentId);
  await db.taskComment.delete({ where: { id: c.id } });
  await taskAudit(db, ctx.id, user.id, "task.comment_deleted");
  await tell(ctx, ctx.shape, "deleted", c.body, user);
  return ctx;
}
