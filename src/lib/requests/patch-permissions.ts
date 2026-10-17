// Extra permission checks for edits: changing the assignee or group needs "assign",
// moving to a completed status needs "close" (on top of "edit").
import { db } from "@/lib/db";
import { oneRequestWhere, type ScopedUser } from "./scope";

async function allowed(user: ScopedUser, action: string, requestId: string) {
  const where = oneRequestWhere(user, action, requestId);
  return Boolean(where && (await db.request.findFirst({ where, select: { id: true } })));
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
