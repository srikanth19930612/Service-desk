// A project's milestones as the reference keeps them: schedule start and end, actual dates,
// an owner, one of the project statuses, a priority, estimated and actual hours and a
// projected end, with a page of their own. `done` follows the status (a completed one), so
// the Gantt chart and the plan keep working.
//
// The milestone rules of Setup > Notification rules > Project are sent from here: the new
// owner and the previous one, and the project owner when a milestone closes, when the last
// one closes, when one is rescheduled or its projected end moves; the milestone owner when
// theirs is rescheduled. Nobody hears of their own change.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { diffFields } from "@/lib/requests/history";
import { removeFiles } from "@/lib/storage";
import { changedFields, childActuals, closeChildren, complete, endingAt, openChildren, readRules, recomputeEffort, scheduleProblem, scheduleProblems, shiftChildren } from "./rules";
import type { ScopedUser } from "@/lib/requests/scope";
import { bulkMessage, type MilestoneOp } from "./milestone-list";
import { defaultProjectStatusId, ProjectError, projectAccess, projectRef, seesMilestone, type Actor } from "./service";

type Tx = Prisma.TransactionClient;

const optDate = z.coerce.date().nullish();
const hours = z.coerce.number().int().min(0).max(100_000).nullish();
export const MilestoneSchema = z
  .object({
    title: z.string().trim().min(1, { error: "Enter a title." }).max(200),
    description: z.string().trim().max(20_000).nullish(),
    ownerId: z.string().min(1).nullish(),
    /** A project status; left out: Open on create, unchanged on edit. */
    statusId: z.string().min(1).nullish(),
    priorityId: z.string().min(1).nullish(),
    startDate: optDate,
    dueDate: optDate,
    actualStart: optDate,
    actualEnd: optDate,
    estimatedHours: hours,
    actualHours: hours,
    projectedEnd: optDate,
  })
  .refine((m) => !m.startDate || !m.dueDate || m.dueDate >= m.startDate, { path: ["dueDate"], error: "The schedule end is before the start." })
  .refine((m) => !m.actualStart || !m.actualEnd || m.actualEnd >= m.actualStart, { path: ["actualEnd"], error: "The actual end is before the start." });
export type MilestoneInput = z.input<typeof MilestoneSchema>;

const TRACKED: Record<string, { label: string; ref?: string }> = {
  title: { label: "Title" },
  description: { label: "Description" },
  ownerId: { label: "Owner", ref: "user" },
  statusId: { label: "Status", ref: "projectStatus" },
  priorityId: { label: "Priority", ref: "priority" },
  startDate: { label: "Schedule start" },
  dueDate: { label: "Schedule end" },
  actualStart: { label: "Actual start" },
  actualEnd: { label: "Actual end" },
  estimatedHours: { label: "Estimated hours" },
  actualHours: { label: "Actual hours" },
  projectedEnd: { label: "Projected end" },
};

type StatusKind = { statusType: "PENDING" | "COMPLETED"; systemKey: string | null };
/** A status that closes a milestone (completed, but not Canceled). Pure. */
export const closes = (s: StatusKind) => s.statusType === "COMPLETED" && s.systemKey !== "canceled";

type Shape = { ownerId: string | null; startDate: Date | null; dueDate: Date | null; projectedEnd: Date | null; closed: boolean };
const sameTime = (a: Date | null, b: Date | null) => (a?.getTime() ?? null) === (b?.getTime() ?? null);

/** Which milestone rules a save sets off (`before` null for a new milestone). Pure. */
export function milestoneEvents(before: Shape | null, after: Shape) {
  return {
    /** The new owner, when there is one and it changed. */
    assignedTo: after.ownerId && after.ownerId !== before?.ownerId ? after.ownerId : null,
    /** The owner who lost it to someone else. */
    previousOwner: before?.ownerId && after.ownerId && before.ownerId !== after.ownerId ? before.ownerId : null,
    rescheduled: Boolean(before) && (!sameTime(before!.startDate, after.startDate) || !sameTime(before!.dueDate, after.dueDate)),
    projected: Boolean(before) && !sameTime(before!.projectedEnd, after.projectedEnd),
    closed: Boolean(before) && after.closed && !before!.closed,
  };
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "not set");

function parse(input: unknown) {
  const r = MilestoneSchema.safeParse(input);
  if (!r.success) throw new ProjectError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

/** A new owner of a milestone must be an active member of the project (Phase 185: not one on the bench). */
async function checkOwner(tx: Tx, projectId: string, ownerId: string | null | undefined) {
  if (ownerId && !(await tx.projectMember.findFirst({ where: { projectId, userId: ownerId, isActive: true }, select: { userId: true } }))) {
    throw new ProjectError("Check the highlighted fields.", { ownerId: ["Choose an active member of the project."] });
  }
}

/** A status picked on the form: it must exist and be active, unless the milestone already has it. */
async function pickStatus(tx: Tx, statusId: string, currentId?: string) {
  const s = await tx.projectStatus.findUnique({ where: { id: statusId }, select: { id: true, name: true, systemKey: true, statusType: true, isActive: true } });
  if (!s || (!s.isActive && s.id !== currentId)) throw new ProjectError("Check the highlighted fields.", { statusId: ["Choose an active status."] });
  return s;
}

const audit = (tx: Tx, entityType: "Project" | "ProjectMilestone", id: string, actor: Actor, action: string, changes?: object) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action, entityType, entityId: id, changes: (changes ?? undefined) as Prisma.InputJsonValue | undefined } });

type Data = ReturnType<typeof parse>;

/**
 * Creates or updates a milestone, keeping `done` with the status, and sends its rules. The
 * project's own rules (rules.ts) apply: restrict, prevent closure, auto-schedule, strict,
 * auto-close, actual time from the tasks, clearing the actual end, added-up effort.
 */
async function write(tx: Tx, projectId: string, milestoneId: string | null, data: Partial<Data>, actor: Actor) {
  const project = await tx.project.findUnique({
    where: { id: projectId },
    select: { id: true, number: true, title: true, ownerId: true, isDeleted: true, settings: true, startDate: true, endDate: true, status: { select: { statusType: true, systemKey: true } } },
  });
  if (!project || project.isDeleted) throw new ProjectError("That project no longer exists.");
  const rules = readRules(project.settings);
  const current = milestoneId ? await tx.projectMilestone.findFirst({ where: { id: milestoneId, projectId }, include: { status: { select: { statusType: true, systemKey: true } } } }) : null;
  if (milestoneId && !current) throw new ProjectError("That milestone no longer exists.");
  if (!current && rules.restrictCompleted && complete(project.status)) throw new ProjectError("Milestones cannot be added to a completed project.");
  // A milestone keeps an owner who has since gone on the bench; a new one must be active.
  if (data.ownerId !== undefined && data.ownerId !== current?.ownerId) await checkOwner(tx, projectId, data.ownerId);
  const status = await pickStatus(tx, data.statusId ?? current?.statusId ?? (await defaultProjectStatusId(tx)), current?.statusId);
  // Estimated hours added up from the tasks are not typed in.
  const typed = rules.aggregateEffort ? { ...data, estimatedHours: undefined } : data;
  const fields = Object.fromEntries(Object.entries({ ...typed, statusId: status.id }).filter(([, v]) => v !== undefined)) as Partial<Data> & { statusId: string };
  const done = status.statusType === "COMPLETED";
  if (current) {
    if (rules.restrictCompleted && (complete(project.status) || current.done) && changedFields(current, fields, ["statusId"], "day").length) {
      throw new ProjectError("This milestone is complete, or its project is: only its status can change.");
    }
    const closesNow = closes(status) && !closes(current.status);
    if (closesNow && rules.preventOpenClosure) {
      const open = await openChildren(tx, projectId, current.id);
      if (open) throw new ProjectError(`Close the milestone's open tasks first (${open} open).`, { statusId: [`${open} open tasks.`] });
    }
    // Auto-schedule: a new start moves the milestone's tasks by as much.
    const moved = rules.autoSchedule && current.startDate && fields.startDate ? fields.startDate.getTime() - current.startDate.getTime() : 0;
    if (moved) await shiftChildren(tx, projectId, moved, current.id);
    if (rules.strict) {
      const why = scheduleProblem(project, { startDate: "startDate" in fields ? (fields.startDate ?? null) : current.startDate, dueDate: "dueDate" in fields ? (fields.dueDate ?? null) : current.dueDate });
      if (why) throw new ProjectError(why, { dueDate: [why] });
      const outside = moved ? await scheduleProblems(tx, projectId, project, current.id) : 0;
      if (outside) throw new ProjectError(`Moving the milestone would take ${outside === 1 ? "1 task" : `${outside} tasks`} outside the project schedule.`, { startDate: ["Tasks would leave the project schedule."] });
    }
    if (closesNow && rules.autoClose) await closeChildren(tx, projectId, new Date(), current.id);
    if (closesNow && rules.actualTimeFromChildren) {
      const a = await childActuals(tx, projectId, current.id);
      if (a.start) fields.actualStart = a.start;
      if (a.end) fields.actualEnd = a.end;
      if (a.minutes) fields.actualHours = Math.round(a.minutes / 60);
    }
    if (current.done && !done && rules.clearActualEndOnReopen) fields.actualEnd = null;
    // Closing records when, unless an actual end was given (as the reference does).
    if (closesNow && !(fields.actualEnd ?? current.actualEnd)) fields.actualEnd = endingAt(new Date(), fields.actualStart ?? current.actualStart);
  } else {
    if (rules.strict) {
      const why = scheduleProblem(project, { startDate: fields.startDate ?? null, dueDate: fields.dueDate ?? null });
      if (why) throw new ProjectError(why, { dueDate: [why] });
    }
    if (closes(status) && !fields.actualEnd) fields.actualEnd = endingAt(new Date(), fields.actualStart);
  }
  let m;
  if (!current) {
    // Last in the milestone order (after the highest place: deletions leave gaps).
    const last = await tx.projectMilestone.aggregate({ where: { projectId }, _max: { sortOrder: true } });
    const n = (last._max.sortOrder ?? -1) + 1;
    m = await tx.projectMilestone.create({ data: { ...fields, title: fields.title ?? "", projectId, done, sortOrder: n } });
    await audit(tx, "Project", projectId, actor, "project.milestone_added", { detail: m.title });
    await audit(tx, "ProjectMilestone", m.id, actor, "milestone.created");
  } else {
    const changes = await diffFields(tx, TRACKED, current, fields);
    if (!changes.length) return current;
    m = await tx.projectMilestone.update({ where: { id: current.id }, data: { ...fields, done } });
    await audit(tx, "ProjectMilestone", m.id, actor, "milestone.updated", { changes });
    // The project's history keeps the headline: reached, reopened, a new owner, or an edit.
    const action = done !== current.done ? (done ? "project.milestone_done" : "project.milestone_reopened") : changes.some((c) => c.field === "ownerId") ? "project.milestone_owner" : "project.milestone_updated";
    const owner = action === "project.milestone_owner" ? changes.find((c) => c.field === "ownerId")?.to : null;
    await audit(tx, "Project", projectId, actor, action, { detail: owner ? `${m.title}: ${owner}` : m.title });
  }

  const ev = milestoneEvents(
    current ? { ownerId: current.ownerId, startDate: current.startDate, dueDate: current.dueDate, projectedEnd: current.projectedEnd, closed: closes(current.status) } : null,
    { ownerId: m.ownerId, startDate: m.startDate, dueDate: m.dueDate, projectedEnd: m.projectedEnd, closed: closes(status) },
  );
  const people = new Map(
    (await tx.user.findMany({ where: { id: { in: [ev.assignedTo, ev.previousOwner, project.ownerId, m.ownerId].filter((x): x is string => Boolean(x)) } }, select: { id: true, name: true, email: true, isActive: true } })).map((u) => [u.id, u]),
  );
  const values = {
    "project.ref": await projectRef(project.number),
    "project.title": project.title,
    "milestone.title": m.title,
    "milestone.start": day(m.startDate),
    "milestone.end": day(m.dueDate),
    "milestone.projectedEnd": day(m.projectedEnd),
    "owner.name": m.ownerId ? (people.get(m.ownerId)?.name ?? "") : "",
    "actor.name": actor.name,
  };
  const link = { label: "Open the milestone", url: `${appUrl()}/projects/${projectId}/milestones/${m.id}` };
  const tell = async (event: string, userId: string | null) => {
    const u = userId && userId !== actor.id ? people.get(userId) : null;
    if (u?.isActive) await notifyEvent(tx, event, { ...values, "user.name": u.name }, [u.email], { entityType: "Project", entityId: projectId, link });
  };
  await tell("project.milestone.assigned", ev.assignedTo);
  await tell("project.milestone.reassigned", ev.previousOwner);
  if (ev.closed) {
    await tell("project.milestone.closed", project.ownerId);
    if (!(await tx.projectMilestone.count({ where: { projectId, done: false } }))) await tell("project.milestone.allClosed", project.ownerId);
  }
  if (ev.rescheduled) {
    await tell("project.milestone.rescheduled.projectOwner", project.ownerId);
    await tell("project.milestone.rescheduled.owner", m.ownerId);
  }
  if (ev.projected) await tell("project.milestone.projected", project.ownerId);
  if (rules.aggregateEffort) await recomputeEffort(tx, projectId);
  return m;
}

/** The milestone form (new when `milestoneId` is null). */
export async function saveMilestone(projectId: string, milestoneId: string | null, input: MilestoneInput, actor: Actor) {
  const data = parse(input);
  return db.$transaction((tx) => write(tx, projectId, milestoneId, data, actor));
}

/** The Plan tab's quick add: a title, a schedule end and an owner. */
export async function addMilestone(projectId: string, title: string, dueDate: Date | null, actor: Actor, ownerId: string | null = null) {
  if (!title.trim()) throw new ProjectError("Enter a title.", { title: ["Enter a title."] });
  return saveMilestone(projectId, null, { title: title.trim().slice(0, 200), dueDate, ownerId }, actor);
}

/** Gives a milestone to a member (or to nobody). */
export async function setMilestoneOwner(projectId: string, milestoneId: string, ownerId: string | null, actor: Actor) {
  await db.$transaction((tx) => write(tx, projectId, milestoneId, { ownerId }, actor));
}

/** The status a milestone closes or reopens to: the built-in one while active, else the first fitting active one. */
async function statusFor(tx: Tx, close: boolean) {
  if (!close) return defaultProjectStatusId(tx);
  const rows = await tx.projectStatus.findMany({ where: { isActive: true, statusType: "COMPLETED" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, systemKey: true, statusType: true } });
  const s = rows.find((r) => r.systemKey === "closed") ?? rows.find(closes);
  if (!s) throw new ProjectError("Set up an active completed project status first (Setup > Project management > Project statuses).");
  return s.id;
}

/** Close and Reopen: the milestone takes the Closed status, or goes back to Open. */
export async function toggleMilestone(projectId: string, milestoneId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const m = await tx.projectMilestone.findFirst({ where: { id: milestoneId, projectId }, select: { done: true } });
    if (!m) throw new ProjectError("That milestone no longer exists.");
    await write(tx, projectId, milestoneId, { statusId: await statusFor(tx, !m.done) }, actor);
  });
}

/** Deletes a milestone with its comments; its tasks stay on the project without a milestone. */
/**
 * "Organize": moves a milestone one place up or down in its project's milestone order. The
 * milestones are numbered 0..n first in their current order (deleted ones leave gaps), then
 * the two neighbours swap. False when it cannot move.
 */
export async function moveMilestone(projectId: string, milestoneId: string, direction: "up" | "down", actor: Actor) {
  return db.$transaction(async (tx) => {
    // Locked, so two moves at once cannot leave two milestones on one place.
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
    const list = await tx.projectMilestone.findMany({ where: { projectId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, title: true } });
    const at = list.findIndex((m) => m.id === milestoneId);
    const to = direction === "up" ? at - 1 : at + 1;
    if (at < 0 || to < 0 || to >= list.length) return false;
    [list[at], list[to]] = [list[to], list[at]];
    for (const [i, m] of list.entries()) await tx.projectMilestone.update({ where: { id: m.id }, data: { sortOrder: i } });
    await audit(tx, "ProjectMilestone", milestoneId, actor, "milestone.moved", { detail: `Milestone order ${to + 1}` });
    return true;
  });
}

/**
 * Phase 176: Close, Pick up, Assign owner and Delete on the milestones ticked in a project's
 * Milestones tab. Each one goes through the same save as on its own (the project's rules, the
 * notification rules, the history); one the person does not see is left out, and the first
 * reason one could not be done is given. `owner` is for Assign: a member's id, or "none".
 */
export async function bulkMilestones(
  user: ScopedUser & { name: string },
  projectId: string,
  ids: string[],
  op: MilestoneOp,
  owner: string | null,
): Promise<{ ok?: true; message?: string; error?: string }> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return { error: "Select at least one milestone." };
  if (unique.length > 100) return { error: "Select at most 100 milestones at a time." };
  const access = await projectAccess(user, projectId);
  if (!access || !(op === "delete" ? access.milestones.delete : access.milestones.edit)) {
    return { error: op === "delete" ? "You cannot delete milestones in this project." : "You cannot change milestones in this project." };
  }
  if (op === "assign" && access.limit) return { error: "You cannot give milestones to someone else." };
  if (op === "assign" && !owner) return { error: "Choose an owner, or Nobody." };
  const ownerId = op === "pickup" ? user.id : owner === "none" ? null : owner;
  const actor: Actor = { id: user.id, name: user.name, type: "user" };
  const rows = await db.projectMilestone.findMany({ where: { id: { in: unique }, projectId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, ownerId: true, done: true } });
  let done = 0;
  let reason: string | undefined;
  for (const m of rows) {
    if (!seesMilestone(access, user.id, m)) continue;
    // Closing one already closed does nothing (and is not counted).
    if (op === "close" && m.done) continue;
    try {
      if (op === "close") await toggleMilestone(projectId, m.id, actor);
      else if (op === "delete") await deleteMilestone(projectId, m.id, actor);
      else await setMilestoneOwner(projectId, m.id, ownerId, actor);
      done++;
    } catch (err) {
      if (!(err instanceof ProjectError)) throw err;
      reason ??= err.fieldErrors?.ownerId?.[0] ?? err.message;
    }
  }
  const message = bulkMessage(op, done, unique.length - done, reason);
  return done ? { ok: true, message } : { error: message };
}

export async function deleteMilestone(projectId: string, milestoneId: string, actor: Actor) {
  const files = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Project" WHERE id = ${projectId} FOR UPDATE`;
    const m = await tx.projectMilestone.findFirst({ where: { id: milestoneId, projectId }, select: { id: true, title: true } });
    if (!m) throw new ProjectError("That milestone no longer exists.");
    // Its own files go with it (the rows by cascade, the stored files once this commits).
    const files = await tx.attachment.findMany({ where: { milestoneId: m.id }, select: { storageKey: true, fileName: true, mimeType: true, size: true } });
    await tx.projectMilestone.delete({ where: { id: m.id } });
    // The rest close up, so the milestone order shows the same number everywhere.
    const rest = await tx.projectMilestone.findMany({ where: { projectId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, sortOrder: true } });
    for (const [i, r] of rest.entries()) if (r.sortOrder !== i) await tx.projectMilestone.update({ where: { id: r.id }, data: { sortOrder: i } });
    await audit(tx, "Project", projectId, actor, "project.milestone_deleted", { detail: m.title });
    return files;
  });
  // Best effort: the milestone is gone either way.
  if (files.length) await removeFiles(files).catch(() => undefined);
}
