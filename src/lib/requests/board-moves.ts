// Phase 409: a card moved to another column of the request board. One request at a time, through
// the request service, so the life cycle, the closure rules, the reason the settings ask for, the
// history and the SLA apply as they do on the request itself. The checks are those of the list's
// bulk actions and of the Activities board (activity-moves.ts): the person's scope for the right
// the move needs, then what the change itself needs (assigning, closing).
import { db } from "@/lib/db";
import { BOARD_BY, BOARD_MOVE_RIGHT, BOARD_NONE, BOARD_NONE_LABEL, type BoardBy } from "./board";
import { patchPermissionError } from "./patch-permissions";
import { oneRequestWhere, type ScopedUser } from "./scope";
import { updateRequest, type RequestPatch } from "./service";

/** A move the board refuses; the request service's own refusals are RequestError. */
export class BoardMoveError extends Error {}

/** What the status dialog sends with a move. */
export type BoardMoveExtra = {
  /** The reason the request settings ask for, or the person's own comment on the change. */
  reason?: string | null;
  /** Used only when the request has no resolution yet. */
  resolution?: string | null;
  closureCodeId?: string | null;
  closureComments?: string | null;
  /** The technician confirmed the requester accepted the fix (closure rule). */
  acknowledged?: boolean;
  firstCallResolved?: boolean;
};

/**
 * Moves one request to the column `key` of the grouping `by`; returns the message to show
 * ("Priority updated to High"). `key` is a value's id, or "none" to clear a priority, technician,
 * group or site. Refusals throw: BoardMoveError here, or the request service's RequestError.
 */
export async function moveBoardCard(user: ScopedUser & { name: string }, requestId: string, by: BoardBy, key: string, extra: BoardMoveExtra = {}): Promise<string> {
  const right = BOARD_MOVE_RIGHT[by];
  const where = oneRequestWhere(user, right, requestId);
  const found = where ? await db.request.findFirst({ where, select: { id: true, groupId: true, resolution: true } }) : null;
  if (!found) throw new BoardMoveError(right === "assign" ? "You cannot assign this request." : "You cannot change this request.");

  const patch: RequestPatch = {};
  let name: string;
  if (key === BOARD_NONE) {
    if (by === "status") throw new BoardMoveError("A request always has a status.");
    name = BOARD_NONE_LABEL[by];
    if (by === "priority") patch.priorityId = null;
    else if (by === "technician") patch.technicianId = null;
    else if (by === "group") patch.groupId = null;
    else patch.siteId = null;
  } else if (by === "status") {
    const status = await db.status.findFirst({ where: { id: key, isActive: true }, select: { id: true, name: true } });
    if (!status) throw new BoardMoveError("Choose one of the statuses.");
    name = status.name;
    patch.statusId = status.id;
    if (extra.closureCodeId) {
      const code = await db.closureCode.findFirst({ where: { id: extra.closureCodeId, isActive: true }, select: { id: true } });
      if (!code) throw new BoardMoveError("Choose one of the closure codes.");
      patch.closureCodeId = code.id;
    }
    if (extra.closureComments?.trim()) patch.closureComments = extra.closureComments.trim();
    // The dialog fills in a resolution the request has none of yet (closing may need one); one
    // already written stays as it is.
    if (extra.resolution?.trim() && !found.resolution?.trim()) patch.resolution = extra.resolution.trim();
  } else if (by === "priority") {
    const priority = await db.priority.findFirst({ where: { id: key, isActive: true }, select: { id: true, name: true } });
    if (!priority) throw new BoardMoveError("Choose one of the priorities.");
    name = priority.name;
    patch.priorityId = priority.id;
  } else if (by === "technician") {
    const tech = await db.user.findFirst({ where: { id: key, isActive: true, userType: "TECHNICIAN" }, select: { id: true, name: true } });
    if (!tech) throw new BoardMoveError("Choose one of the technicians.");
    // As on the Activities board (and the request's own technician choice), a request with a
    // group goes only to a technician of that group.
    if (found.groupId) {
      const member = await db.technicianGroup.count({ where: { id: found.groupId, members: { some: { userId: tech.id } } } });
      if (!member) throw new BoardMoveError("Choose a technician of the request's group.");
    }
    name = tech.name;
    patch.technicianId = tech.id;
  } else if (by === "group") {
    const group = await db.technicianGroup.findFirst({ where: { id: key, isActive: true }, select: { id: true, name: true } });
    if (!group) throw new BoardMoveError("Choose one of the groups.");
    name = group.name;
    patch.groupId = group.id;
  } else {
    const site = await db.site.findFirst({ where: { id: key, isActive: true }, select: { id: true, name: true } });
    if (!site) throw new BoardMoveError("Choose one of the sites.");
    name = site.name;
    patch.siteId = site.id;
  }

  // Assigning needs the assign right and a completed status the close right, for this request.
  const denied = await patchPermissionError(user, found.id, patch);
  if (denied) throw new BoardMoveError(denied);
  await updateRequest(found.id, patch, { id: user.id, name: user.name, type: "user" }, {
    reason: extra.reason?.trim().slice(0, 500) || undefined,
    acknowledged: Boolean(extra.acknowledged),
    ...(extra.firstCallResolved !== undefined ? { firstCallResolved: extra.firstCallResolved } : {}),
  });
  return `${BOARD_BY[by]} updated to ${name}`;
}
