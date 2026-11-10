// Moving a card on the Activities board, as the reference allows: to another status, priority or
// owner. The column names the target by its key (a status by name, a priority or technician by
// id); it is looked up here, and the change goes through the record's own code with the checks
// its page makes: a request through its edit right, the assignment rights, the life cycle, the
// closure rules and the status reason; a task through its record's task rights and the task
// closure rules. Cards cannot be moved between modules.
import type { TaskStatus } from "@/generated/prisma/client";
import { updateActivity } from "@/lib/activities";
import { type GroupBy, type QueueSource, TASK_STATUS_NAME, UNASSIGNED } from "@/lib/activity-queue";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { patchPermissionError } from "@/lib/requests/patch-permissions";
import { oneRequestWhere } from "@/lib/requests/scope";
import { type RequestPatch, updateRequest } from "@/lib/requests/service";
import { checkStatusSchedule, scheduleStatusChange, type StatusScheduleInput } from "@/lib/requests/status-schedule";
import { changeTask } from "@/lib/tasks/operations";

export class MoveError extends Error {}

export type MoveField = Exclude<GroupBy, "module">;
const FIELD_LABEL: Record<MoveField, string> = { status: "Status", priority: "Priority", owner: "Owner/Technician" };
export const isMoveField = (v: unknown): v is MoveField => v === "status" || v === "priority" || v === "owner";

/** What a request's status dialog sends with the move. */
export type MoveExtra = {
  reason?: string | null;
  resolution?: string | null;
  closureCodeId?: string | null;
  closureComments?: string | null;
  acknowledged?: boolean;
  /** The First Call Resolution box, where the dialog showed it. */
  firstCallResolved?: boolean;
  /** A later status change set from the dialog's Status Scheduler. */
  schedule?: StatusScheduleInput | null;
};

/** The task statuses by the reference's names (a completed task sits under Closed). */
const TASK_STATUS_BY_NAME: Record<string, TaskStatus> = {
  ...Object.fromEntries(Object.entries(TASK_STATUS_NAME).map(([status, name]) => [name.toLocaleLowerCase(), status as TaskStatus])),
  completed: "COMPLETED",
  cancelled: "CANCELED",
};

type Target = { name: string; statusId?: string | null; taskStatus?: TaskStatus | null; id?: string | null };

async function targetOf(field: MoveField, key: string): Promise<Target> {
  if (field === "status") {
    const status = await db.status.findFirst({ where: { isActive: true, name: { equals: key, mode: "insensitive" } }, select: { id: true, name: true } });
    const taskStatus = TASK_STATUS_BY_NAME[key.toLocaleLowerCase()] ?? null;
    return { name: status?.name ?? (taskStatus ? TASK_STATUS_NAME[taskStatus] : key), statusId: status?.id ?? null, taskStatus };
  }
  if (key === UNASSIGNED) return { name: "Unassigned", id: null };
  if (field === "priority") {
    const p = await db.priority.findFirst({ where: { id: key, isActive: true }, select: { id: true, name: true } });
    if (!p) throw new MoveError("Choose one of the priorities.");
    return { name: p.name, id: p.id };
  }
  const tech = await db.user.findFirst({ where: { id: key, isActive: true, userType: "TECHNICIAN" }, select: { id: true, name: true } });
  if (!tech) throw new MoveError("Choose one of the technicians.");
  return { name: tech.name, id: tech.id };
}

const TASK_KIND = { "request-task": "request", work: "work", project: "project" } as const;

/**
 * Moves one card to the column `key` of the grouping `field`; returns the message to show
 * ("Status updated to In Progress"). Refusals throw: MoveError here, or the record's own error.
 */
export async function moveCard(user: CurrentUser, card: { source: QueueSource; id: string }, field: GroupBy, key: string, extra: MoveExtra = {}): Promise<string> {
  if (!isMoveField(field)) throw new MoveError("Drag and drop is not possible here: cards cannot be moved across modules.");
  const target = await targetOf(field, key);
  const message = `${FIELD_LABEL[field]} updated to ${target.name}`;

  if (card.source === "request") {
    const where = oneRequestWhere(user, "edit", card.id);
    const found = where ? await db.request.findFirst({ where, select: { id: true, groupId: true, resolution: true } }) : null;
    if (!found) throw new MoveError("You cannot change this request.");
    // As in the reference (and the request's own technician choice), a request with a group goes
    // only to a technician of that group.
    if (field === "owner" && target.id && found.groupId) {
      const member = await db.technicianGroup.count({ where: { id: found.groupId, members: { some: { userId: target.id } } } });
      if (!member) throw new MoveError("Choose a technician of the request's group.");
    }
    const patch: RequestPatch = {};
    if (field === "status") {
      if (!target.statusId) throw new MoveError(`A request cannot have the status ${target.name}.`);
      patch.statusId = target.statusId;
      if (extra.closureCodeId) patch.closureCodeId = extra.closureCodeId;
      if (extra.closureComments?.trim()) patch.closureComments = extra.closureComments.trim();
      // The dialog fills in a resolution the request has none of yet (closing may need one); one
      // already written stays as it is.
      if (extra.resolution?.trim() && !found.resolution?.trim()) patch.resolution = extra.resolution.trim();
    } else if (field === "priority") patch.priorityId = target.id ?? null;
    else patch.technicianId = target.id ?? null;
    const denied = await patchPermissionError(user, card.id, patch);
    if (denied) throw new MoveError(denied);
    // A schedule set with the move is checked first, so a refusal leaves the request as it was.
    if (extra.schedule) await checkStatusSchedule(user, card.id, extra.schedule);
    await updateRequest(card.id, patch, { id: user.id, name: user.name, type: "user" }, {
      reason: extra.reason?.trim() || undefined,
      acknowledged: Boolean(extra.acknowledged),
      ...(extra.firstCallResolved !== undefined ? { firstCallResolved: extra.firstCallResolved } : {}),
    });
    if (extra.schedule) await scheduleStatusChange(user, card.id, extra.schedule);
    return extra.schedule ? `${message}; a later status change is scheduled` : message;
  }

  const change: { status?: TaskStatus; priorityId?: string | null; ownerId?: string | null } = {};
  if (field === "status") {
    if (!target.taskStatus) throw new MoveError(`A task cannot have the status ${target.name}.`);
    change.status = target.taskStatus;
  } else if (field === "priority") change.priorityId = target.id ?? null;
  else change.ownerId = target.id ?? null;

  if (card.source === "activity") await updateActivity(card.id, change, user);
  else await changeTask(user, TASK_KIND[card.source], card.id, change);
  return message;
}
