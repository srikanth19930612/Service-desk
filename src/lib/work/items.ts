// Notes, tasks and time entries on problems, changes and releases. One set of tables
// (WorkNote, WorkTask, TimeEntry) with an owner column per record kind; history goes to the
// AuditLog under the owner's entity type. Callers check access before calling these.
import { labourCost, rateOf } from "@/lib/costs";
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { applyRecordFields } from "@/lib/record-fields";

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

// Notes -------------------------------------------------------------------------

export async function addNote(owner: Owner, body: string, actor: WorkActor) {
  const text = body.trim();
  if (!text) throw new WorkError("Write a note first.", { body: ["Write a note first."] });
  if (text.length > 20_000) throw new WorkError("That note is too long.", { body: ["Keep notes under 20,000 characters."] });
  return db.$transaction(async (tx) => {
    const note = await tx.workNote.create({ data: { ...ownerWhere(owner), authorId: actor.id, body: text } as Prisma.WorkNoteUncheckedCreateInput });
    await recordWork(tx, owner, actor, "note.added");
    return note;
  });
}

export async function deleteNote(owner: Owner, noteId: string, actor: WorkActor) {
  await db.$transaction(async (tx) => {
    const note = await tx.workNote.findFirst({ where: { id: noteId, ...ownerWhere(owner) } });
    if (!note) throw new WorkError("That note no longer exists.");
    if (note.authorId !== actor.id) throw new WorkError("You can only delete your own notes.");
    await tx.workNote.delete({ where: { id: note.id } });
    await recordWork(tx, owner, actor, "note.deleted");
  });
}

// Tasks -------------------------------------------------------------------------

export const WorkTaskSchema = z.object({
  title: z.string().trim().min(1, { error: "Enter a title." }).max(250),
  description: z.string().max(5000).nullish(),
  ownerId: z.string().nullish(),
  dueAt: z.coerce.date().nullish(),
  stage: z.string().max(40).nullish(),
});

export async function addTask(owner: Owner, input: z.input<typeof WorkTaskSchema>, actor: WorkActor, options: { custom?: Record<string, unknown> } = {}) {
  const data = parse(WorkTaskSchema, input);
  return db.$transaction(async (tx) => {
    // Additional fields (module TASK) apply only when the form showed them.
    const cf = await applyRecordFields(tx, "TASK", options.custom, {});
    if (cf?.errors) throw new WorkError("Check the highlighted fields.", cf.errors);
    const task = await tx.workTask.create({
      data: { ...ownerWhere(owner), ...data, customFields: cf?.values ?? {}, createdById: actor.id } as Prisma.WorkTaskUncheckedCreateInput,
    });
    await recordWork(tx, owner, actor, "task.created", { title: task.title });
    await notifyTaskOwner(tx, owner, task, actor);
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
    { "task.title": task.title, "task.parent": parent.label, "task.dueBy": task.dueAt ? task.dueAt.toISOString().slice(0, 10) : "—", "user.name": user.name, "actor.name": actor.name ?? "The service desk" },
    [user.email],
    { entityType: OWNERS[owner.kind].entity, entityId: owner.id, link: { label: "Open it", url: parent.url } },
  );
}

export type WorkTaskStatus = "OPEN" | "IN_PROGRESS" | "ON_HOLD" | "COMPLETED" | "CANCELED";

export async function setTaskStatus(owner: Owner, taskId: string, status: WorkTaskStatus, actor: WorkActor) {
  await db.$transaction(async (tx) => {
    const found = await tx.workTask.findFirst({ where: { id: taskId, ...ownerWhere(owner) } });
    if (!found) throw new WorkError("That task no longer exists.");
    const task = await tx.workTask.update({
      where: { id: found.id },
      data: { status, completedAt: status === "COMPLETED" ? new Date() : null },
    });
    await recordWork(tx, owner, actor, "task.updated", { title: task.title, status });
  });
}

export async function deleteTask(owner: Owner, taskId: string, actor: WorkActor) {
  await db.$transaction(async (tx) => {
    const found = await tx.workTask.findFirst({ where: { id: taskId, ...ownerWhere(owner) } });
    if (!found) throw new WorkError("That task no longer exists.");
    await tx.workTask.delete({ where: { id: found.id } });
    await recordWork(tx, owner, actor, "task.deleted", { title: found.title });
  });
}

/** Tasks not yet completed or cancelled, optionally only those of one stage. */
export function openTaskCount(tx: Tx | typeof db, owner: Owner, stage?: string) {
  return tx.workTask.count({
    where: { ...ownerWhere(owner), status: { notIn: ["COMPLETED", "CANCELED"] }, ...(stage ? { stage } : {}) },
  });
}

// Time spent --------------------------------------------------------------------

export const TimeEntrySchema = z.object({
  minutes: z.coerce.number().int().min(1, { error: "Enter at least one minute." }).max(24 * 60 * 7),
  description: z.string().max(5000).nullish(),
  typeId: z.string().nullish(),
  otherCharges: z.coerce.number().min(0).max(100_000_000).default(0),
});

export async function addLog(owner: Owner, input: z.input<typeof TimeEntrySchema>, actor: WorkActor) {
  if (!actor.id) throw new WorkError("Only people can log time.");
  const data = parse(TimeEntrySchema, input);
  return db.$transaction(async (tx) => {
    const log = await tx.timeEntry.create({
      data: {
        ...ownerWhere(owner),
        ...data,
        otherCharges: data.otherCharges.toFixed(2),
        cost: labourCost(data.minutes, await rateOf(tx, actor.id!)).toFixed(2),
        technicianId: actor.id,
      } as Prisma.TimeEntryUncheckedCreateInput,
    });
    await recordWork(tx, owner, actor, "worklog.added", { minutes: log.minutes });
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
