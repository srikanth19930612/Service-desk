// Notes, tasks and time entries on problems, changes and releases. One set of tables
// (WorkNote, WorkTask, TimeEntry) with an owner column per record kind; history goes to the
// AuditLog under the owner's entity type. Callers check access before calling these.
import { labourCost, rateOf } from "@/lib/costs";
import { notifyTaskSaved, notifyTimeLogged, shapeOfProjectTask, shapeOfTask, taskAudit, type TaskKind } from "@/lib/tasks/notices";
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dayText } from "@/lib/history-values";
import { LIVE_TASK } from "@/lib/projects/trash";
import { removeFiles } from "@/lib/storage";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { applyRecordFields } from "@/lib/record-fields";
import { getSetting } from "@/lib/settings";
import { completeMessage, missingToComplete, taskDateErrors, TaskFieldsSchema } from "@/lib/tasks/fields";
import { dependencyMessage, openPredecessors } from "@/lib/tasks/dependency";

type Tx = Prisma.TransactionClient;

export const OWNERS = {
  problem: { column: "problemId", entity: "Problem" },
  change: { column: "changeId", entity: "Change" },
  release: { column: "releaseId", entity: "Release" },
  project: { column: "projectId", entity: "Project" },
} as const;
export type OwnerKind = keyof typeof OWNERS;
export type Owner = { kind: OwnerKind; id: string };
export type WorkActor = { id: string | null; type: "user" | "system"; name?: string | null };
const whoOf = (a: WorkActor) => ({ id: a.id, name: a.name ?? "The service desk" });

export class WorkError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** `{ problemId: id }` style filter / data for an owner. */
export function ownerWhere(owner: Owner): Record<string, string> {
  return { [OWNERS[owner.kind].column]: owner.id };
}

export async function recordWork(tx: Tx | typeof db, owner: Owner, actor: WorkActor, action: string, changes?: object) {
  await tx.auditLog.create({
    data: {
      actorId: actor.id,
      actorType: actor.type,
      action,
      entityType: OWNERS[owner.kind].entity,
      entityId: owner.id,
      changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined,
    },
  });
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const r = schema.safeParse(input);
  if (!r.success) throw new WorkError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

/** ITSM setting "lock closed changes": nothing more is added to a closed change. */
async function assertWritable(owner: Owner) {
  if (owner.kind !== "change") return;
  if (!(await getSetting("itsm")).lockClosedChanges) return;
  const c = await db.change.findUnique({ where: { id: owner.id }, select: { completedAt: true } });
  if (c?.completedAt) throw new WorkError("This change is closed: its tasks, notes and time can no longer change.");
}

// Notes -------------------------------------------------------------------------

export async function addNote(owner: Owner, body: string, actor: WorkActor) {
  await assertWritable(owner);
  const text = body.trim();
  if (!text) throw new WorkError("Write a note first.", { body: ["Write a note first."] });
  if (text.length > 20_000) throw new WorkError("That note is too long.", { body: ["Keep notes under 20,000 characters."] });
  return db.$transaction(async (tx) => {
    const note = await tx.workNote.create({ data: { ...ownerWhere(owner), authorId: actor.id, body: text } as Prisma.WorkNoteUncheckedCreateInput });
    await recordWork(tx, owner, actor, "note.added");
    return note;
  });
}

/** A note's text as the history shows it: at most 300 characters (Phase 319). */
export const workNoteExcerpt = (text: string) => (text.length > 300 ? `${text.slice(0, 299)}…` : text);

/**
 * Phase 319: changes the text of one of the person's own notes (the reference's Edit beside a note;
 * requests' notes got it in Phase 318). The same rules as adding one, and a locked closed change
 * refuses it. The history records the text before and after; the same text records nothing.
 */
export async function editNote(owner: Owner, noteId: string, body: string, actor: WorkActor) {
  await assertWritable(owner);
  const text = body.trim();
  if (!text) throw new WorkError("Write a note first.", { body: ["Write a note first."] });
  if (text.length > 20_000) throw new WorkError("That note is too long.", { body: ["Keep notes under 20,000 characters."] });
  await db.$transaction(async (tx) => {
    const note = await tx.workNote.findFirst({ where: { id: noteId, ...ownerWhere(owner) } });
    if (!note) throw new WorkError("That note no longer exists.");
    if (note.authorId !== actor.id) throw new WorkError("You can only edit your own notes.");
    if (note.body === text) return;
    await tx.workNote.update({ where: { id: note.id }, data: { body: text } });
    await recordWork(tx, owner, actor, "note.edited", { changes: [{ field: "note", label: "Note", from: workNoteExcerpt(note.body), to: workNoteExcerpt(text) }] });
  });
}

/**
 * Deletes a note: the author's own, or (Phase 322, `anyNote`) anyone's for a person who may delete
 * the record (src/lib/work/access.ts, mayDeleteAnyNote).
 */
export async function deleteNote(owner: Owner, noteId: string, actor: WorkActor, options: { anyNote?: boolean } = {}) {
  // Phase 319: a locked closed change keeps its notes, as it refuses new ones.
  await assertWritable(owner);
  await db.$transaction(async (tx) => {
    const note = await tx.workNote.findFirst({ where: { id: noteId, ...ownerWhere(owner) } });
    if (!note) throw new WorkError("That note no longer exists.");
    if (note.authorId !== actor.id && !options.anyNote) throw new WorkError("You can only delete your own notes.");
    await tx.workNote.delete({ where: { id: note.id } });
    // Phase 319: the history names what was deleted.
    await recordWork(tx, owner, actor, "note.deleted", { detail: workNoteExcerpt(note.body) });
  });
}

// Tasks -------------------------------------------------------------------------

export const WorkTaskSchema = TaskFieldsSchema.extend({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  description: z.string().max(5000).nullish(),
  ownerId: z.string().nullish(),
  dueAt: z.coerce.date().nullish(),
  stage: z.string().max(40).nullish(),
});

export async function addTask(
  owner: Owner,
  input: z.input<typeof WorkTaskSchema>,
  actor: WorkActor,
  /** `templateId` (Phase 198): the task template it is added from; no form can post it. */
  options: { custom?: Record<string, unknown>; templateId?: string | null } = {},
) {
  await assertWritable(owner);
  const data = parse(WorkTaskSchema, input);
  const dateErrors = taskDateErrors(data);
  if (dateErrors) throw new WorkError("Check the task dates.", dateErrors);
  return db.$transaction(async (tx) => {
    // Additional fields (module TASK) apply only when the form showed them.
    const cf = await applyRecordFields(tx, "TASK", options.custom, {});
    if (cf?.errors) throw new WorkError("Check the highlighted fields.", cf.errors);
    // The task template it comes from, held until the task is in (a template deleted meanwhile is simply not named).
    const templateId = options.templateId ? ((await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "TaskTemplate" WHERE id = ${options.templateId} FOR SHARE`)[0]?.id ?? null) : null;
    const task = await tx.workTask.create({
      data: { ...ownerWhere(owner), ...data, customFields: cf?.values ?? {}, createdById: actor.id, templateId } as Prisma.WorkTaskUncheckedCreateInput,
    });
    await recordWork(tx, owner, actor, "task.created", { title: task.title });
    await notifyTaskOwner(tx, owner, task, actor);
    await notifyTaskSaved(tx, owner.kind as TaskKind, owner.id, null, shapeOfTask(task), whoOf(actor), task.id);
    return task;
  });
}

/** The record a task belongs to: a label for the email and the page to open. */
async function parentOf(tx: Tx, owner: Owner) {
  if (owner.kind === "project") {
    const p = await tx.project.findUniqueOrThrow({ where: { id: owner.id }, select: { title: true } });
    return { label: `project ${p.title}`, url: `${appUrl()}/projects/${owner.id}?tab=tasks` };
  }
  const row =
    owner.kind === "problem"
      ? await tx.problem.findUniqueOrThrow({ where: { id: owner.id }, select: { number: true, title: true } })
      : owner.kind === "change"
        ? await tx.change.findUniqueOrThrow({ where: { id: owner.id }, select: { number: true, title: true } })
        : await tx.release.findUniqueOrThrow({ where: { id: owner.id }, select: { number: true, title: true } });
  return { label: `${owner.kind} ${row.title}`, url: `${appUrl()}/${owner.kind}s/${row.number}?tab=tasks` };
}

/** Tells a task's owner when someone else gives it to them (the "Task assigned" rule). */
async function notifyTaskOwner(tx: Tx, owner: Owner, task: { title: string; ownerId: string | null; dueAt: Date | null }, actor: WorkActor) {
  if (!task.ownerId || task.ownerId === actor.id) return;
  const user = await tx.user.findUnique({ where: { id: task.ownerId }, select: { name: true, email: true, isActive: true } });
  if (!user?.isActive) return;
  const parent = await parentOf(tx, owner);
  await notifyEvent(
    tx,
    "task.assigned.owner",
    { "task.title": task.title, "task.parent": parent.label, "task.dueBy": dayText(task.dueAt), "user.name": user.name, "actor.name": actor.name ?? "The service desk" },
    [user.email],
    { entityType: OWNERS[owner.kind].entity, entityId: owner.id, link: { label: "Open it", url: parent.url } },
  );
}

export type WorkTaskStatus = "OPEN" | "IN_PROGRESS" | "ON_HOLD" | "COMPLETED" | "CANCELED";

/** Edits a task's fields (not its status); the form sends every field it shows. */
export async function updateTask(owner: Owner, taskId: string, input: z.input<typeof WorkTaskSchema>, actor: WorkActor, options: { custom?: Record<string, unknown> } = {}) {
  await assertWritable(owner);
  const data = parse(WorkTaskSchema, input);
  return db.$transaction(async (tx) => {
    const found = await tx.workTask.findFirst({ where: { id: taskId, ...ownerWhere(owner) } });
    if (!found) throw new WorkError("That task no longer exists.");
    const dateErrors = taskDateErrors({ ...found, ...data });
    if (dateErrors) throw new WorkError("Check the task dates.", dateErrors);
    const cf = await applyRecordFields(tx, "TASK", options.custom, found.customFields);
    if (cf?.errors) throw new WorkError("Check the highlighted fields.", cf.errors);
    const task = await tx.workTask.update({ where: { id: found.id }, data: { ...data, ...(cf ? { customFields: cf.values } : {}) } as Prisma.WorkTaskUncheckedUpdateInput });
    await recordWork(tx, owner, actor, "task.updated", { title: task.title });
    if (task.ownerId !== found.ownerId) await notifyTaskOwner(tx, owner, task, actor);
    await notifyTaskSaved(tx, owner.kind as TaskKind, owner.id, shapeOfTask(found), shapeOfTask(task), whoOf(actor), task.id);
    return task;
  });
}

export async function setTaskStatus(owner: Owner, taskId: string, status: WorkTaskStatus, actor: WorkActor) {
  await assertWritable(owner);
  await db.$transaction(async (tx) => {
    const found = await tx.workTask.findFirst({ where: { id: taskId, ...ownerWhere(owner) } });
    if (!found) throw new WorkError("That task no longer exists.");
    // Task closure rules hold back a person completing it, not the system.
    if (status === "COMPLETED" && found.status !== "COMPLETED" && actor.type === "user") {
      const missing = missingToComplete(found, (await getSetting("closureRules", tx)).task.requiredFields);
      if (missing.length) throw new WorkError(completeMessage(missing));
      // Phase 183: nor while a task it waits on is still open.
      const open = await openPredecessors(tx, "work", found.id);
      if (open.length) throw new WorkError(dependencyMessage(open));
    }
    const task = await tx.workTask.update({
      where: { id: found.id },
      data: { status, completedAt: status === "COMPLETED" ? new Date() : null },
    });
    await recordWork(tx, owner, actor, "task.updated", { title: task.title, status });
    await notifyTaskSaved(tx, owner.kind as TaskKind, owner.id, shapeOfTask(found), shapeOfTask(task), whoOf(actor), task.id);
  });
}

export async function deleteTask(owner: Owner, taskId: string, actor: WorkActor) {
  const files = await db.$transaction(async (tx) => {
    const found = await tx.workTask.findFirst({ where: { id: taskId, ...ownerWhere(owner) } });
    if (!found) throw new WorkError("That task no longer exists.");
    await tx.taskTimer.deleteMany({ where: { taskId: found.id } });
    // Phase 188: its own files go with it (the rows by cascade, the stored files once this commits).
    const files = await tx.attachment.findMany({ where: { workTaskId: found.id }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
    await tx.workTask.delete({ where: { id: found.id } });
    await recordWork(tx, owner, actor, "task.deleted", { title: found.title });
    return files;
  });
  // Best effort: the task is gone either way.
  if (files.length) await removeFiles(files).catch(() => undefined);
}

/** Tasks not yet completed or cancelled, optionally only those of one stage. */
export function openTaskCount(tx: Tx | typeof db, owner: Owner, stage?: string) {
  return tx.workTask.count({
    where: { ...ownerWhere(owner), status: { notIn: ["COMPLETED", "CANCELED"] }, ...(stage ? { stage } : {}) },
  });
}

// Time spent --------------------------------------------------------------------

/** Whether the problem, change, release or project is closed (Request settings > worklogs). */
async function ownerClosed(owner: Owner) {
  if (owner.kind === "problem") return ["CLOSED", "CANCELLED"].includes((await db.problem.findUnique({ where: { id: owner.id }, select: { status: true } }))?.status ?? "");
  if (owner.kind === "change") return Boolean((await db.change.findUnique({ where: { id: owner.id }, select: { completedAt: true } }))?.completedAt);
  if (owner.kind === "release") return Boolean((await db.release.findUnique({ where: { id: owner.id }, select: { completedAt: true } }))?.completedAt);
  const p = await db.project.findUnique({ where: { id: owner.id }, select: { status: { select: { statusType: true } } } });
  return p?.status.statusType === "COMPLETED";
}

export const TimeEntrySchema = z.object({
  minutes: z.coerce.number().int().min(1, { error: "Enter at least one minute." }).max(24 * 60 * 7),
  description: z.string().max(5000).nullish(),
  typeId: z.string().nullish(),
  otherCharges: z.coerce.number().min(0).max(100_000_000).default(0),
});

/** Logs time on a record, or on one of its tasks (`taskId`: a project task for projects). */
export async function addLog(owner: Owner, input: z.input<typeof TimeEntrySchema>, actor: WorkActor, options: { taskId?: string } = {}) {
  await assertWritable(owner);
  if (!actor.id) throw new WorkError("Only people can log time.");
  if ((await getSetting("requests")).blockWorklogOnClosed && (await ownerClosed(owner))) throw new WorkError("Time cannot be logged on a closed record.");
  const data = parse(TimeEntrySchema, input);
  return db.$transaction(async (tx) => {
    // The task must belong to the record.
    const projectTask = options.taskId && owner.kind === "project" ? await tx.projectTask.findFirst({ where: { id: options.taskId, projectId: owner.id, ...LIVE_TASK } }) : null;
    const workTask = options.taskId && owner.kind !== "project" ? await tx.workTask.findFirst({ where: { id: options.taskId, ...ownerWhere(owner) } }) : null;
    if (options.taskId && !projectTask && !workTask) throw new WorkError("That task is not on this record.");
    const log = await tx.timeEntry.create({
      data: {
        ...ownerWhere(owner),
        ...data,
        workTaskId: workTask?.id ?? null,
        projectTaskId: projectTask?.id ?? null,
        otherCharges: data.otherCharges.toFixed(2),
        cost: labourCost(data.minutes, await rateOf(tx, actor.id!)).toFixed(2),
        technicianId: actor.id,
      } as Prisma.TimeEntryUncheckedCreateInput,
    });
    await recordWork(tx, owner, actor, "worklog.added", { minutes: log.minutes });
    const task = projectTask ? shapeOfProjectTask(projectTask) : workTask ? shapeOfTask(workTask) : null;
    if (task) {
      await taskAudit(tx, (projectTask ?? workTask)!.id, actor.id, "task.time_added", `${log.minutes} min`);
      await notifyTimeLogged(tx, owner.kind as TaskKind, owner.id, task, log.minutes, whoOf(actor));
    }
    return log;
  });
}

export async function deleteLog(owner: Owner, logId: string, actor: WorkActor) {
  await db.$transaction(async (tx) => {
    const found = await tx.timeEntry.findFirst({ where: { id: logId, ...ownerWhere(owner) } });
    if (!found) throw new WorkError("That entry no longer exists.");
    await tx.timeEntry.delete({ where: { id: found.id } });
    await recordWork(tx, owner, actor, "worklog.deleted", { minutes: found.minutes });
  });
}
