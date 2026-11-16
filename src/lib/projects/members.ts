// Phase 185: Delete, Assign Project Role and Assign User Status on the members selected on a
// project's Members tab, for people who may manage its members. Each member goes through the
// same code as the tab's own form (setMember, setMemberStatus): the project manager stays an
// active member, roles must be active, and the history records each change. Server only.
import { db } from "@/lib/db";
import { ProjectError, projectAccess, setMember, setMemberStatus, type Actor } from "./service";
import { memberBulkMessage, type MemberOp } from "./member-list";
import type { ScopedUser } from "@/lib/requests/scope";

export async function bulkMembers(user: ScopedUser & { name: string }, projectId: string, rawIds: string[], op: MemberOp, value: string | null): Promise<{ ok?: true; message?: string; error?: string }> {
  const ids = [...new Set(rawIds.filter(Boolean))].slice(0, 500);
  if (!ids.length) return { error: "Select at least one member." };
  const access = await projectAccess(user, projectId);
  if (!access?.manageMembers) return { error: "You cannot change this project's members." };
  if (op === "role" && !value) return { error: "Choose the project role." };
  if (op === "status" && value !== "active" && value !== "inactive") return { error: "Choose the user status." };
  const actor: Actor = { id: user.id, name: user.name, type: "user" };
  // Only the project's members: the tab's own form adds people.
  const members = new Set((await db.projectMember.findMany({ where: { projectId, userId: { in: ids } }, select: { userId: true } })).map((m) => m.userId));
  let done = 0;
  let reason: string | undefined;
  for (const userId of ids.filter((id) => members.has(id))) {
    try {
      if (op === "delete") await setMember(projectId, userId, null, actor);
      else if (op === "role") await setMember(projectId, userId, value, actor);
      else await setMemberStatus(projectId, userId, value === "active", actor);
      done++;
    } catch (err) {
      if (!(err instanceof ProjectError)) throw err;
      reason ??= Object.values(err.fieldErrors ?? {})[0]?.[0] ?? err.message;
    }
  }
  const message = memberBulkMessage(op, done, ids.length - done, reason);
  return done ? { ok: true, message } : { error: message };
}
