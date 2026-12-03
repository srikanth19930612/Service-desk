// Phase 185: Delete, Assign Project Role and Assign User Status on the members selected on a
// project's Members tab, for people who may manage its members. Each member goes through the
// same code as the tab's own form (setMember, setMemberStatus): the project manager stays an
// active member, roles must be active, and the history records each change. Server only.
import { db } from "@/lib/db";
import { ProjectError, projectAccess, setMember, setMemberStatus, type Actor } from "./service";
import { memberBulkMessage, type MemberOp } from "./member-list";
import type { ScopedUser } from "@/lib/requests/scope";
import type { CurrentUser } from "@/lib/auth/user-context";
import { bulkMilestones } from "./milestones";
import { bulkProjectTasks } from "./task-bulk";
import { NOBODY } from "./task-list";
import { LIVE_MILESTONE, LIVE_TASK } from "./trash";

/** At most this many tasks or milestones go in one call of their own bulk actions. */
const CHUNK = { tasks: 500, milestones: 100 } as const;
const chunks = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/**
 * Phase 323: the reference's bench, where "their milestones and tasks can be given to other members":
 * hands the selected members' open tasks (not completed or canceled) and open milestones (not closed) to one
 * active member, or to nobody (`to` "none"), for people who may manage the members. Each task and
 * milestone goes through the Tasks and Milestones tabs' own Assign owner (bulkProjectTasks,
 * bulkMilestones): the person's task and milestone rights, the project's rules, the notices and the
 * history. Work already the new owner's, and the new owner's own, stay as they are.
 */
export async function handOverWork(user: CurrentUser, projectId: string, rawIds: string[], to: string | null): Promise<{ ok?: true; message?: string; error?: string }> {
  const ids = [...new Set(rawIds.filter(Boolean))].slice(0, 500);
  if (!ids.length) return { error: "Select at least one member." };
  const access = await projectAccess(user, projectId);
  if (!access?.manageMembers) return { error: "You cannot change this project's members." };
  if (!to) return { error: "Choose who takes their work, or Nobody." };
  if (to !== NOBODY && !(await db.projectMember.findFirst({ where: { projectId, userId: to, isActive: true }, select: { userId: true } }))) {
    return { error: "Choose an active member of the project, or Nobody." };
  }
  const from = (await db.projectMember.findMany({ where: { projectId, userId: { in: ids } }, select: { userId: true } })).map((m) => m.userId).filter((id) => id !== to);
  const [tasks, milestones] = from.length
    ? await Promise.all([
        db.projectTask.findMany({ where: { projectId, ownerId: { in: from }, status: { notIn: ["COMPLETED", "CANCELED"] }, ...LIVE_TASK }, select: { id: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
        db.projectMilestone.findMany({ where: { projectId, ownerId: { in: from }, done: false, ...LIVE_MILESTONE }, select: { id: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
      ])
    : [[], []];
  if (!tasks.length && !milestones.length) return { ok: true, message: "The selected members have no open tasks or milestones." };
  const parts: string[] = [];
  let anyDone = false;
  for (const part of chunks(tasks.map((t) => t.id), CHUNK.tasks)) {
    const r = await bulkProjectTasks(user, projectId, part, "owner", to);
    anyDone ||= Boolean(r.ok);
    parts.push((r.message ?? r.error)!);
  }
  for (const part of chunks(milestones.map((m) => m.id), CHUNK.milestones)) {
    const r = await bulkMilestones(user, projectId, part, "assign", to);
    anyDone ||= Boolean(r.ok);
    parts.push((r.message ?? r.error)!);
  }
  const message = parts.join(" ");
  return anyDone ? { ok: true, message } : { error: message };
}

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
