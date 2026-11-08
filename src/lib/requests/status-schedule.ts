// The reference's Status Scheduler: a request's status set to change by itself at a later time.
// A request has at most one such change. It is set with a status change (the request's status
// controls, or a card moved on the Activities board), shown on the request until it is made, and
// cancelled from there. When due, the worker makes it as the person who set it, so the request's
// life cycle and closure rules hold as if they had made it then; a change that cannot be made is
// kept, with why, until it is cancelled or set again.
import { db } from "@/lib/db";
import { fromLocalInput } from "@/lib/local-time";
import { recordHistory } from "./history";
import { oneRequestWhere, type ScopedUser } from "./scope";
import { RequestError, SYSTEM_ACTOR, updateRequest } from "./service";

export type StatusScheduleInput = { statusId: string; runAt: Date };

/**
 * The schedule asked for by a form's "Schedule status change" fields (`scheduleOn`, the To
 * status `scheduleStatusId`, and On `scheduleAt` as a local date and time); null when not asked.
 */
export function readStatusSchedule(
  form: { on: unknown; statusId: unknown; at: unknown },
  zone: string,
  now = new Date(),
): { ok: true; value: StatusScheduleInput | null } | { ok: false; fieldErrors: Record<string, string[]> } {
  if (form.on !== "on" && form.on !== true) return { ok: true, value: null };
  const fieldErrors: Record<string, string[]> = {};
  const statusId = typeof form.statusId === "string" ? form.statusId.trim() : "";
  if (!statusId) fieldErrors.scheduleStatusId = ["Choose the status to change to."];
  const at = typeof form.at === "string" && form.at.trim() ? fromLocalInput(form.at.trim(), zone) : null;
  if (!at || Number.isNaN(at.getTime())) fieldErrors.scheduleAt = ["Pick when the status changes."];
  else if (at.getTime() <= now.getTime()) fieldErrors.scheduleAt = ["Pick a time in the future."];
  if (Object.keys(fieldErrors).length) return { ok: false, fieldErrors };
  return { ok: true, value: { statusId, runAt: at! } };
}

type Actor = ScopedUser & { name: string };

/**
 * Checks a schedule before anything is saved: the To status is active, and one that completes the
 * request needs the close right (whatever the request's status is now). Returns the status.
 */
export async function checkStatusSchedule(user: ScopedUser, requestId: string, input: StatusScheduleInput) {
  const status = await db.status.findFirst({ where: { id: input.statusId, isActive: true }, select: { id: true, name: true, statusType: true } });
  if (!status) throw new RequestError("Choose an active status.", { scheduleStatusId: ["Choose an active status."] });
  if (status.statusType === "COMPLETED") {
    const where = oneRequestWhere(user, "close", requestId);
    if (!where || !(await db.request.count({ where }))) {
      const denied = "You do not have permission to resolve or close requests.";
      throw new RequestError(denied, { scheduleStatusId: [denied] });
    }
  }
  return status;
}

/** Sets (or replaces) the request's scheduled status change; the person needs the rights the change itself needs. */
export async function scheduleStatusChange(user: Actor, requestId: string, input: StatusScheduleInput) {
  const status = await checkStatusSchedule(user, requestId, input);
  await db.$transaction(async (tx) => {
    const data = { statusId: status.id, runAt: input.runAt, createdById: user.id, failedAt: null, error: null };
    await tx.requestStatusSchedule.upsert({ where: { requestId }, create: { requestId, ...data }, update: data });
    await recordHistory(tx, requestId, { id: user.id, type: "user" }, "status.scheduled", {
      changes: [
        { field: "scheduleStatus", label: "Status to change to", from: null, to: status.name },
        { field: "scheduleAt", label: "On", from: null, to: input.runAt.toISOString() },
      ],
    });
  });
}

/** Cancels the request's scheduled status change, if it has one. */
export async function cancelStatusSchedule(user: { id: string }, requestId: string) {
  await db.$transaction(async (tx) => {
    const found = await tx.requestStatusSchedule.findUnique({ where: { requestId }, include: { status: { select: { name: true } } } });
    if (!found) return;
    await tx.requestStatusSchedule.delete({ where: { requestId } });
    await recordHistory(tx, requestId, { id: user.id, type: "user" }, "status.schedule_cancelled", {
      changes: [{ field: "scheduleStatus", label: "Status to change to", from: found.status.name, to: null }],
    });
  });
}

/**
 * Makes the status changes that are due. One already in place is just cleared; one on a request
 * deleted or archived since is dropped; one refused by the request's rules is kept as failed.
 */
export async function runDueStatusSchedules(now = new Date()) {
  const due = await db.requestStatusSchedule.findMany({
    where: { runAt: { lte: now }, failedAt: null },
    orderBy: { runAt: "asc" },
    take: 200,
    include: { request: { select: { statusId: true, isDeleted: true, archivedAt: true } }, status: { select: { name: true } }, createdBy: { select: { id: true, name: true, isActive: true } } },
  });
  let changed = 0;
  let failed = 0;
  for (const s of due) {
    if (s.request.isDeleted || s.request.archivedAt || s.request.statusId === s.statusId) {
      await db.requestStatusSchedule.deleteMany({ where: { id: s.id } });
      continue;
    }
    try {
      // Made as the person who set it, so the request's rules apply; never by the system in their place.
      if (!s.createdBy?.isActive) throw new Error("The person who set it is no longer active.");
      const actor = { id: s.createdBy.id, name: s.createdBy.name, type: "user" as const };
      await updateRequest(s.requestId, { statusId: s.statusId }, actor, { reason: "Scheduled status change" });
      await db.requestStatusSchedule.deleteMany({ where: { id: s.id } });
      changed++;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await db.$transaction(async (tx) => {
        await tx.requestStatusSchedule.update({ where: { id: s.id }, data: { failedAt: now, error: message.slice(0, 500) } });
        await recordHistory(tx, s.requestId, SYSTEM_ACTOR, "status.schedule_failed", { reason: `${s.status.name}: ${message}`.slice(0, 500) });
      });
      failed++;
    }
  }
  return { changed, failed };
}
