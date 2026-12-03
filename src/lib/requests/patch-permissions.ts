// Extra permission checks for edits: changing the assignee or group needs "assign",
// moving to a completed status needs "close" (on top of "edit").
import { db } from "@/lib/db";
import { skipStale } from "@/lib/edit-collisions";
import { oneRequestWhere, type ScopedUser } from "./scope";

async function allowed(user: ScopedUser, action: string, requestId: string) {
  const where = oneRequestWhere(user, action, requestId);
  return Boolean(where && (await db.request.findFirst({ where, select: { id: true } })));
}

/**
 * Phase 334: on a person's own edit page, the technician and group it sent unchanged though someone
 * reassigned the request after the page was drawn (`mark`) are taken out of `patch` when the person
 * may not assign, so the save leaves the new assignment and is not refused for it. The edit form
 * lets them pick a technician too, so a pick of theirs on a field reassigned since is dropped the same
 * way (they could not make it anyway). Returns the fields taken out.
 */
export async function skipStaleAssignment(user: ScopedUser, requestId: string, patch: Record<string, unknown>, mark: Date | null): Promise<string[]> {
  if (!mark || !("technicianId" in patch || "groupId" in patch)) return [];
  const current = await db.request.findUnique({ where: { id: requestId }, select: { technicianId: true, groupId: true } });
  if (!current) return [];
  const differing = (["technicianId", "groupId"] as const).some((k) => k in patch && (patch[k] ?? null) !== current[k]);
  if (!differing || (await allowed(user, "assign", requestId))) return [];
  return skipStale("Request", requestId, mark, patch, current, ["technicianId", "groupId"]);
}

/** Returns an error message when `patch` needs a permission the user lacks, otherwise null. */
export async function patchPermissionError(
  user: ScopedUser,
  requestId: string,
  patch: { technicianId?: string | null; groupId?: string | null; statusId?: string | null },
): Promise<string | null> {
  const current = await db.request.findUnique({
    where: { id: requestId },
    select: { technicianId: true, groupId: true, statusId: true },
  });
  if (!current) return "Request not found.";

  const assigning =
    ("technicianId" in patch && (patch.technicianId ?? null) !== current.technicianId) ||
    ("groupId" in patch && (patch.groupId ?? null) !== current.groupId);
  if (assigning && !(await allowed(user, "assign", requestId))) return "You do not have permission to assign requests.";

  if (patch.statusId && patch.statusId !== current.statusId) {
    const status = await db.status.findUnique({ where: { id: patch.statusId }, select: { statusType: true } });
    if (status?.statusType === "COMPLETED" && !(await allowed(user, "close", requestId))) {
      return "You do not have permission to resolve or close requests.";
    }
  }
  return null;
}
