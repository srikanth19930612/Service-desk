// The task rules of Setup > Notification rules > Task, for every kind of task: request tasks,
// the tasks of problems, changes and releases, and project tasks. One view of the three tables:
// the deadline is the scheduled end, else the due date (project tasks: their due date); a task
// is closed once completed or canceled (project tasks: completed at 100%).
//
// - The previous owner when a task goes to someone else; the owner when it is rescheduled;
//   the person who added it when it closes; the technicians of a group it is given to.
// - The owner of the record it belongs to when a task is rescheduled, completed, when the last
//   open one is finished, and when one is overdue (request and problem: the technician; change:
//   the owner; release: the manager; project: the owner, and the milestone's owner too).
// - Overdue (worker, hourly): once per deadline, to the task's owner (else its group's
//   technicians) and the record's owner; marked whether or not the rules are on. Phase 411: a
//   project task is due on a day, so it is overdue once that day is over in the desk's zone.
//
// Nobody hears of their own action. Template plans, merges and reminders send nothing here.
import type { Prisma, TaskStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { LIVE_TASK } from "@/lib/projects/trash";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { todayIn } from "@/lib/tasks/progress";
import { appTimeZone } from "@/lib/time";

type Tx = Prisma.TransactionClient | typeof db;
export type TaskKind = "request" | "problem" | "change" | "release" | "project";
type Who = { id: string | null; name: string };

/** A task as the rules see it. */
export type TaskShape = {
  title: string;
  ownerId: string | null;
  groupId: string | null;
  createdById: string | null;
  status: TaskStatus;
  start: Date | null;
  deadline: Date | null;
  milestoneId?: string | null;
};

type RecordTask = { title: string; ownerId: string | null; groupId: string | null; createdById: string | null; status: TaskStatus; scheduledStart: Date | null; scheduledEnd: Date | null; dueAt: Date | null };
type ProjectTaskRow = { title: string; ownerId: string | null; groupId: string | null; createdById: string | null; status: TaskStatus; startDate: Date | null; dueDate: Date | null; milestoneId: string | null };

/** Request, problem, change and release tasks. Pure. */
export const shapeOfTask = (t: RecordTask): TaskShape => ({ title: t.title, ownerId: t.ownerId, groupId: t.groupId, createdById: t.createdById, status: t.status, start: t.scheduledStart, deadline: t.scheduledEnd ?? t.dueAt });
/** Project tasks. Pure. */
export const shapeOfProjectTask = (t: ProjectTaskRow): TaskShape => ({
  title: t.title,
  ownerId: t.ownerId,
  groupId: t.groupId,
  createdById: t.createdById,
  status: t.status,
  start: t.startDate,
  deadline: t.dueDate,
  milestoneId: t.milestoneId,
});

const CLOSED: TaskStatus[] = ["COMPLETED", "CANCELED"];
const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** Which rules a save sets off (`before` null for a new task). Pure. */
export function taskEvents(before: TaskShape | null, after: TaskShape) {
  const closed = CLOSED.includes(after.status) && !(before && CLOSED.includes(before.status));
  return {
    previousOwner: before?.ownerId && before.ownerId !== after.ownerId ? before.ownerId : null,
    newGroup: after.groupId && after.groupId !== before?.groupId ? after.groupId : null,
    rescheduled: Boolean(before) && (!sameTime(before!.start, after.start) || !sameTime(before!.deadline, after.deadline)),
    closed,
    completed: closed && after.status === "COMPLETED",
  };
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
const STATUS: Record<TaskStatus, string> = { OPEN: "open", IN_PROGRESS: "in progress", ON_HOLD: "on hold", COMPLETED: "completed", CANCELED: "canceled" };

/** The record a task belongs to: its label, page, owners and how many of its tasks are open. */
export async function parentOf(tx: Tx, kind: TaskKind, id: string, milestoneId?: string | null) {
  const open = { status: { in: ["OPEN", "IN_PROGRESS", "ON_HOLD"] as TaskStatus[] } };
  if (kind === "request") {
    const r = await tx.request.findUniqueOrThrow({ where: { id }, select: { number: true, kind: true, technicianId: true } });
    return { entity: "Request", id, label: `request ${formatRef(r, await getSetting("requests", tx))}`, url: `${appUrl()}/requests/${r.number}?tab=tasks`, owners: [r.technicianId], openTasks: () => tx.requestTask.count({ where: { requestId: id, ...open } }) };
  }
  if (kind === "project") {
    const p = await tx.project.findUniqueOrThrow({ where: { id }, select: { title: true, ownerId: true } });
    const m = milestoneId ? await tx.projectMilestone.findUnique({ where: { id: milestoneId }, select: { ownerId: true } }) : null;
    return { entity: "Project", id, label: `project ${p.title}`, url: `${appUrl()}/projects/${id}?tab=tasks`, owners: [p.ownerId, m?.ownerId ?? null], openTasks: () => tx.projectTask.count({ where: { projectId: id, ...open, ...LIVE_TASK } }) };
  }
  const row =
    kind === "problem"
      ? await tx.problem.findUniqueOrThrow({ where: { id }, select: { number: true, title: true, technicianId: true } }).then((p) => ({ ...p, owner: p.technicianId }))
      : kind === "change"
        ? await tx.change.findUniqueOrThrow({ where: { id }, select: { number: true, title: true, ownerId: true } }).then((c) => ({ ...c, owner: c.ownerId }))
        : await tx.release.findUniqueOrThrow({ where: { id }, select: { number: true, title: true, managerId: true } }).then((r) => ({ ...r, owner: r.managerId }));
  const column = kind === "problem" ? "problemId" : kind === "change" ? "changeId" : "releaseId";
  return { entity: kind === "problem" ? "Problem" : kind === "change" ? "Change" : "Release", id, label: `${kind} ${row.title}`, url: `${appUrl()}/${kind}s/${row.number}?tab=tasks`, owners: [row.owner], openTasks: () => tx.workTask.count({ where: { [column]: id, ...open } }) };
}

type Parent = Awaited<ReturnType<typeof parentOf>>;

/** Sends one rule to these people (active, not the actor, each once); technicians get the link. */
async function tell(tx: Tx, event: string, ids: (string | null | undefined)[], task: TaskShape, parent: Parent, actor: Who | null, extra: Record<string, string> = {}) {
  const wanted = [...new Set(ids.filter((x): x is string => Boolean(x) && x !== actor?.id))];
  if (!wanted.length) return;
  const people = await tx.user.findMany({ where: { id: { in: wanted }, isActive: true }, select: { name: true, email: true, userType: true } });
  for (const p of people) {
    await notifyEvent(
      tx,
      event,
      { "task.title": task.title, "task.parent": parent.label, "task.start": day(task.start), "task.dueBy": day(task.deadline), "task.status": STATUS[task.status], "user.name": p.name, "actor.name": actor?.name ?? "The system", ...extra },
      [p.email],
      { entityType: parent.entity, entityId: parent.id, link: p.userType === "TECHNICIAN" ? { label: "Open the tasks", url: parent.url } : null },
    );
  }
}

/** The active technicians of a group. */
async function groupTechnicians(tx: Tx, groupId: string) {
  const g = await tx.technicianGroup.findUnique({ where: { id: groupId }, select: { name: true, members: { select: { userId: true } } } });
  return { name: g?.name ?? "", ids: g?.members.map((m) => m.userId) ?? [] };
}

/** A line in the task's history (its audit trail, kept from Phase 55 on). */
export const taskAudit = (tx: Tx, taskId: string, actorId: string | null, action: string, detail?: string) =>
  tx.auditLog.create({ data: { actorId, actorType: actorId ? "user" : "system", action, entityType: "Task", entityId: taskId, changes: detail ? { detail } : undefined } });

/**
 * The task rules for a task a person created or changed, and a line in its history. Call after
 * the write, in its transaction.
 */
export async function notifyTaskSaved(tx: Tx, kind: TaskKind, parentId: string, before: TaskShape | null, after: TaskShape, actor: Who, taskId: string) {
  const ev = taskEvents(before, after);
  await taskAudit(
    tx,
    taskId,
    actor.id,
    !before ? "task.created" : ev.closed ? "task.closed" : before.status !== after.status ? "task.status" : "task.updated",
    before && before.status !== after.status ? STATUS[after.status] : undefined,
  );
  if (!ev.previousOwner && !ev.newGroup && !ev.rescheduled && !ev.closed) return;
  const parent = await parentOf(tx, kind, parentId, after.milestoneId);
  if (ev.previousOwner) await tell(tx, "task.reassigned.owner", [ev.previousOwner], after, parent, actor);
  if (ev.newGroup) {
    const g = await groupTechnicians(tx, ev.newGroup);
    // The owner has the "assigned" mail.
    await tell(tx, "task.group.assigned", g.ids.filter((id) => id !== after.ownerId), after, parent, actor, { "group.name": g.name });
  }
  if (ev.rescheduled) {
    await tell(tx, "task.rescheduled.owner", [after.ownerId], after, parent, actor);
    await tell(tx, "task.parent.rescheduled", parent.owners, after, parent, actor);
  }
  if (ev.closed) {
    await tell(tx, "task.closed.creator", [after.createdById], after, parent, actor);
    if (ev.completed) await tell(tx, "task.parent.completed", parent.owners, after, parent, actor);
    // The last open task finished (canceled ones count as finished).
    if ((await parent.openTasks()) === 0) await tell(tx, "task.parent.allCompleted", parent.owners, after, parent, actor);
    await notifyPrecedingDone(tx, kind, taskId, after, parent, actor);
  }
}

type Waiting = { title: string; ownerId: string | null; groupId: string | null; status: TaskStatus; waitsOn: { dependsOn: { status: TaskStatus } }[] };

/**
 * A task closed: each open task that waits on it, and now waits on nothing unfinished
 * (canceled counts as finished), is ready. Its owner and its group's technicians hear.
 * Dependencies only inform: they never stop anyone starting or closing a task.
 */
async function notifyPrecedingDone(tx: Tx, kind: TaskKind, taskId: string, closed: TaskShape, parent: Parent, actor: Who) {
  const select = { task: { select: { title: true, ownerId: true, groupId: true, status: true, waitsOn: { select: { dependsOn: { select: { status: true } } } } } } } as const;
  const rows: { task: Waiting }[] =
    kind === "request"
      ? await tx.requestTaskLink.findMany({ where: { dependsOnId: taskId }, select })
      : kind === "project"
        ? await tx.projectTaskLink.findMany({ where: { dependsOnId: taskId }, select })
        : await tx.workTaskLink.findMany({ where: { dependsOnId: taskId }, select });
  for (const { task } of rows) {
    if (CLOSED.includes(task.status) || task.waitsOn.some((w) => !CLOSED.includes(w.dependsOn.status))) continue;
    const shape: TaskShape = { title: task.title, ownerId: task.ownerId, groupId: task.groupId, createdById: null, status: task.status, start: null, deadline: null };
    const extra = { "preceding.title": closed.title };
    await tell(tx, "task.preceding.owner", [task.ownerId], shape, parent, actor, extra);
    if (task.groupId) {
      const g = await groupTechnicians(tx, task.groupId);
      await tell(tx, "task.preceding.group", g.ids.filter((id) => id !== task.ownerId), shape, parent, actor, { ...extra, "group.name": g.name });
    }
  }
}

/** Time logged on a task: its owner hears, unless they logged it. */
export async function notifyTimeLogged(tx: Tx, kind: TaskKind, parentId: string, task: TaskShape, minutes: number, actor: Who) {
  if (!task.ownerId || task.ownerId === actor.id) return;
  const parent = await parentOf(tx, kind, parentId, task.milestoneId);
  const spent = minutes >= 60 ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
  await tell(tx, "task.time.owner", [task.ownerId], task, parent, actor, { "time.spent": spent });
}

type Due = { id: string; kind: TaskKind; parentId: string; deadline: Date };

/**
 * The worker's hourly pass: open tasks past their deadline, of records not in the trash. Each
 * is told once per deadline; the mark is set whether or not the rules are on, and a new
 * deadline sends it again.
 */
export async function sendTaskOverdueNotices(now = new Date(), zone = appTimeZone()) {
  const due: Due[] = [
    ...(
      await db.$queryRaw<{ id: string; parentId: string; deadline: Date }[]>`
        SELECT t.id, t."requestId" AS "parentId", COALESCE(t."scheduledEnd", t."dueAt") AS deadline
        FROM "RequestTask" t JOIN "Request" r ON r.id = t."requestId"
        WHERE NOT r."isDeleted" AND t.status NOT IN ('COMPLETED', 'CANCELED')
          AND COALESCE(t."scheduledEnd", t."dueAt") < ${now}
          AND COALESCE(t."scheduledEnd", t."dueAt") IS DISTINCT FROM t."overdueNotifiedFor"
        LIMIT 1000`
    ).map((r) => ({ ...r, kind: "request" as const })),
    ...(
      await db.$queryRaw<{ id: string; problemId: string | null; changeId: string | null; releaseId: string | null; deadline: Date }[]>`
        SELECT t.id, t."problemId", t."changeId", t."releaseId", COALESCE(t."scheduledEnd", t."dueAt") AS deadline
        FROM "WorkTask" t
        LEFT JOIN "Problem" p ON p.id = t."problemId"
        LEFT JOIN "Change" c ON c.id = t."changeId"
        LEFT JOIN "Release" r ON r.id = t."releaseId"
        WHERE t.status NOT IN ('COMPLETED', 'CANCELED')
          AND COALESCE(p."isDeleted", c."isDeleted", r."isDeleted", false) = false
          AND COALESCE(t."scheduledEnd", t."dueAt") < ${now}
          AND COALESCE(t."scheduledEnd", t."dueAt") IS DISTINCT FROM t."overdueNotifiedFor"
        LIMIT 1000`
    ).map((r) => ({ id: r.id, deadline: r.deadline, kind: (r.problemId ? "problem" : r.changeId ? "change" : "release") as TaskKind, parentId: (r.problemId ?? r.changeId ?? r.releaseId)! })),
    ...(
      await db.$queryRaw<{ id: string; parentId: string; deadline: Date }[]>`
        SELECT t.id, t."projectId" AS "parentId", t."dueDate" AS deadline
        FROM "ProjectTask" t JOIN "Project" p ON p.id = t."projectId"
        WHERE NOT p."isDeleted" AND t."trashedAt" IS NULL AND t.status NOT IN ('COMPLETED', 'CANCELED')
          AND t."dueDate" < ${todayIn(now, zone)} AND t."dueDate" IS DISTINCT FROM t."overdueNotifiedFor"
        LIMIT 1000`
    ).map((r) => ({ ...r, kind: "project" as const })),
  ];
  let sent = 0;
  for (const d of due) {
    // Claim it first, so two workers never send the same notice.
    const claim = { where: { id: d.id, OR: [{ overdueNotifiedFor: null }, { overdueNotifiedFor: { not: d.deadline } }] }, data: { overdueNotifiedFor: d.deadline } };
    const claimed = d.kind === "request" ? await db.requestTask.updateMany(claim) : d.kind === "project" ? await db.projectTask.updateMany(claim) : await db.workTask.updateMany(claim);
    if (claimed.count !== 1) continue;
    const task =
      d.kind === "request"
        ? shapeOfTask(await db.requestTask.findUniqueOrThrow({ where: { id: d.id } }))
        : d.kind === "project"
          ? shapeOfProjectTask(await db.projectTask.findUniqueOrThrow({ where: { id: d.id } }))
          : shapeOfTask(await db.workTask.findUniqueOrThrow({ where: { id: d.id } }));
    const parent = await parentOf(db, d.kind, d.parentId, task.milestoneId);
    const to = task.ownerId ? [task.ownerId] : task.groupId ? (await groupTechnicians(db, task.groupId)).ids : [];
    await tell(db, "task.overdue.owner", to, task, parent, null);
    await tell(db, "task.parent.overdue", parent.owners, task, parent, null);
    sent++;
  }
  return { sent };
}
