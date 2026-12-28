// Phase 301: the reference's "change a technician to a requester". The person keeps their account and
// history but is no longer a technician: their requests, problems and changes that are not closed
// (resolved ones included) become unassigned, while closed and canceled ones stay theirs as a record;
// they leave their technician groups, and their roles become the Requester role. As in the reference,
// it is one bulk step: the records' histories show it, but no notices or business rules run.
import { db } from "@/lib/db";
import { recordHistory } from "@/lib/requests/history";
import { recordWork } from "@/lib/work/items";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { recordMilestoneChange } from "@/lib/projects/rules";

export class ToRequesterError extends Error {}

/**
 * Phase 326 adds their open project tasks and milestones unassigned, and the projects they were put
 * on the bench of; Phase 327 the releases they engineered and their request, problem, change and
 * release tasks (`tasks`).
 */
export type ToRequesterResult = { requests: number; problems: number; changes: number; releases: number; tasks: number; projectTasks: number; milestones: number; projects: number };

const REASON = "Technician changed to requester";

/** Changes a technician to a requester, unassigning what is still open with them. */
export async function changeToRequester(userId: string, actor: { id: string; name: string }): Promise<ToRequesterResult> {
  if (userId === actor.id) throw new ToRequesterError("You cannot change yourself to a requester.");
  return db.$transaction(async (tx) => {
    const person = await tx.user.findUnique({ where: { id: userId }, select: { id: true, name: true, userType: true, anonymizedAt: true } });
    if (!person) throw new ToRequesterError("That person no longer exists.");
    if (person.userType !== "TECHNICIAN") throw new ToRequesterError("They are already a requester.");
    if (person.anonymizedAt) throw new ToRequesterError("This person was anonymized: their details can no longer be changed.");
    const by = { id: actor.id, type: "user" as const, name: actor.name };

    // Requests: closed and canceled ones stay theirs (finished work); the rest become unassigned.
    const finished = (await tx.status.findMany({ where: { systemKey: { in: ["closed", "canceled"] } }, select: { id: true } })).map((s) => s.id);
    const requests = await tx.request.findMany({ where: { technicianId: userId, statusId: { notIn: finished } }, select: { id: true } });
    for (const r of requests) {
      await tx.request.update({ where: { id: r.id }, data: { technicianId: null } });
      await recordHistory(tx, r.id, by, "request.updated", { changes: [{ field: "technicianId", label: "Technician", from: person.name, to: null }], reason: REASON } as never);
    }

    const problems = await tx.problem.findMany({ where: { technicianId: userId, status: { notIn: ["CLOSED", "CANCELLED"] } }, select: { id: true } });
    for (const p of problems) {
      await tx.problem.update({ where: { id: p.id }, data: { technicianId: null } });
      await recordWork(tx, { kind: "problem", id: p.id }, by, "problem.updated", { changes: [{ field: "technicianId", label: "Technician", from: person.name, to: null }], reason: REASON });
    }

    // A change is finished once completed (or canceled), which sets completedAt.
    const changes = await tx.change.findMany({ where: { ownerId: userId, completedAt: null }, select: { id: true } });
    for (const c of changes) {
      await tx.change.update({ where: { id: c.id }, data: { ownerId: null } });
      await recordWork(tx, { kind: "change", id: c.id }, by, "change.updated", { changes: [{ field: "ownerId", label: "Change owner", from: person.name, to: null }], reason: REASON });
    }

    // Phase 327: the releases they engineer (who builds and deploys a release, as the change owner a
    // change), and their tasks on requests, problems, changes and releases, by the same rule. A
    // release's manager stays, as a change's does.
    const releases = await tx.release.findMany({ where: { engineerId: userId, completedAt: null, isDeleted: false }, select: { id: true } });
    for (const r of releases) {
      await tx.release.update({ where: { id: r.id }, data: { engineerId: null } });
      await recordWork(tx, { kind: "release", id: r.id }, by, "release.updated", { changes: [{ field: "engineerId", label: "Release engineer", from: person.name, to: null }], reason: REASON });
    }
    const openTask = { ownerId: userId, status: { notIn: ["COMPLETED" as const, "CANCELED" as const] } };
    const requestTasks = await tx.requestTask.findMany({ where: { ...openTask, request: { isDeleted: false } }, select: { id: true, title: true, requestId: true } });
    for (const t of requestTasks) {
      await tx.requestTask.update({ where: { id: t.id }, data: { ownerId: null } });
      await recordHistory(tx, t.requestId, by, "task.updated", { title: `${t.title}: ${person.name} no longer owns it`, reason: REASON });
    }
    const workTasks = await tx.workTask.findMany({
      where: { ...openTask, OR: [{ problem: { isDeleted: false } }, { change: { isDeleted: false } }, { release: { isDeleted: false } }] },
      select: { id: true, title: true, problemId: true, changeId: true, releaseId: true },
    });
    for (const t of workTasks) {
      await tx.workTask.update({ where: { id: t.id }, data: { ownerId: null } });
      const owner = t.problemId ? { kind: "problem" as const, id: t.problemId } : t.changeId ? { kind: "change" as const, id: t.changeId } : { kind: "release" as const, id: t.releaseId! };
      await recordWork(tx, owner, by, "task.updated", { detail: `${t.title}: ${person.name} no longer owns it`, reason: REASON });
    }

    // Phase 326: their project work, by the same rule (what is not finished becomes unassigned).
    // Projects are worked in the console, which a requester cannot reach.
    const projectAudit = (projectId: string, action: string, detail: string) =>
      tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action, entityType: "Project", entityId: projectId, changes: { detail, reason: REASON } } });
    const liveProject = { isDeleted: false };
    const projectTasks = await tx.projectTask.findMany({ where: { ownerId: userId, status: { notIn: ["COMPLETED", "CANCELED"] }, ...LIVE_TASK, project: liveProject }, select: { id: true, title: true, projectId: true } });
    for (const t of projectTasks) {
      await tx.projectTask.update({ where: { id: t.id }, data: { ownerId: null } });
      await projectAudit(t.projectId, "project.task_updated", `${t.title}: ${person.name} no longer owns it`);
    }
    const milestones = await tx.projectMilestone.findMany({ where: { ownerId: userId, done: false, ...LIVE_MILESTONE, project: liveProject }, select: { id: true, title: true, projectId: true, ownerId: true } });
    for (const m of milestones) {
      await tx.projectMilestone.update({ where: { id: m.id }, data: { ownerId: null } });
      await projectAudit(m.projectId, "project.milestone_owner", `${m.title}: ${person.name} no longer owns it`);
      // Phase 329: the milestone's own history too, so its edit page opened before does not give it back.
      await recordMilestoneChange(tx, m.id, { id: actor.id }, m, { ownerId: null }, REASON);
    }
    // On the bench of the projects they are a member of (Phase 185), except those they manage: the
    // project manager stays an active member, as a change's manager stays (Phase 301).
    const memberships = await tx.projectMember.findMany({ where: { userId, isActive: true, project: { ...liveProject, NOT: { ownerId: userId } } }, select: { projectId: true } });
    for (const m of memberships) {
      await tx.projectMember.update({ where: { projectId_userId: { projectId: m.projectId, userId } }, data: { isActive: false } });
      await projectAudit(m.projectId, "project.member_status", `${person.name}: Inactive`);
    }

    // The person: a requester, with the Requester role only, no technician groups and no access to Passwords.
    const requesterRole = await tx.role.findUnique({ where: { name: "Requester" }, select: { id: true } });
    await tx.userRole.deleteMany({ where: { userId } });
    if (requesterRole) await tx.userRole.create({ data: { userId, roleId: requesterRole.id } });
    await tx.technicianGroupMember.deleteMany({ where: { userId } });
    await tx.passwordAccess.deleteMany({ where: { userId } });
    await tx.user.update({ where: { id: userId }, data: { userType: "REQUESTER", poApprovalLimit: null } });
    const result = {
      requests: requests.length,
      problems: problems.length,
      changes: changes.length,
      releases: releases.length,
      tasks: requestTasks.length + workTasks.length,
      projectTasks: projectTasks.length,
      milestones: milestones.length,
      projects: memberships.length,
    };
    await tx.auditLog.create({ data: { actorId: actor.id, actorType: "user", action: "user.changed_to_requester", entityType: "User", entityId: userId, changes: result } });
    return result;
  });
}
