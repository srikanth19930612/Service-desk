import { notifyReleaseLink } from "@/lib/releases/service";
// Links between ITSM records added in Phase 35: changes linked to changes, sub releases under
// a parent release, and problems associated with a release. Callers check that the user may
// edit the record and see the other one; history is written on both ends.
import { db } from "@/lib/db";
import { LIVE_MILESTONE } from "@/lib/projects/trash";
import { ChangeError, type ChangeActor } from "@/lib/changes/service";
import { ReleaseError, type ReleaseActor } from "@/lib/releases/service";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";
import { projectRef } from "@/lib/projects/service";

/**
 * Links a parent change and a child change (Phase 140, the reference's Linked parent change and
 * Linked child changes). A child has one parent, and a change is either a parent or a child,
 * never both. `field` names the form field an error belongs to; the optional comment goes into
 * the history of both changes.
 */
export async function linkChanges(parentId: string, childId: string, actor: ChangeActor, options: { comment?: string | null; field?: string } = {}) {
  const field = options.field ?? "change";
  const refuse = (message: string, hint: string) => new ChangeError(message, { [field]: [hint] });
  if (parentId === childId) throw refuse("A change cannot be linked to itself.", "That is this change.");
  await db.$transaction(async (tx) => {
    const [parent, child] = await Promise.all([
      tx.change.findUnique({ where: { id: parentId }, select: { number: true, isDeleted: true } }),
      tx.change.findUnique({ where: { id: childId }, select: { number: true, isDeleted: true } }),
    ]);
    if (!parent || parent.isDeleted || !child || child.isDeleted) throw new ChangeError("That change no longer exists.");
    const exists = await tx.changeLink.findFirst({ where: { OR: [{ fromId: parentId, toId: childId }, { fromId: childId, toId: parentId }] } });
    if (exists) throw refuse("Those changes are already linked.", "Already linked.");
    const { changePrefix } = await getSetting("itsm", tx);
    const ref = (n: number) => `${changePrefix}${n}`;
    const [parentsParent, childsParent, childsChildren] = await Promise.all([
      tx.changeLink.findUnique({ where: { toId: parentId }, select: { from: { select: { number: true } } } }),
      tx.changeLink.findUnique({ where: { toId: childId }, select: { from: { select: { number: true } } } }),
      tx.changeLink.count({ where: { fromId: childId } }),
    ]);
    if (parentsParent) throw refuse(`${ref(parent.number)} is a child of ${ref(parentsParent.from.number)}, so it cannot have child changes.`, `${ref(parent.number)} is a child change.`);
    if (childsParent) throw refuse(`${ref(child.number)} already has the parent change ${ref(childsParent.from.number)}; detach it there first.`, `${ref(child.number)} already has a parent change.`);
    if (childsChildren) throw refuse(`${ref(child.number)} has child changes of its own, so it cannot have a parent.`, `${ref(child.number)} is a parent change.`);
    await tx.changeLink.create({ data: { fromId: parentId, toId: childId } });
    const comment = options.comment?.trim() ? ` Comments: ${options.comment.trim()}` : "";
    await recordWork(tx, { kind: "change", id: childId }, actor, "change.parent_linked", { detail: `${ref(parent.number)} linked as the parent of this change.${comment}` });
    await recordWork(tx, { kind: "change", id: parentId }, actor, "change.child_linked", { detail: `${ref(child.number)} linked as a child of this change.${comment}` });
  });
}

/** Takes off the link between two changes, whichever is the parent. */
export async function unlinkChanges(aId: string, bId: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const link = await tx.changeLink.findFirst({ where: { OR: [{ fromId: aId, toId: bId }, { fromId: bId, toId: aId }] }, include: { from: { select: { number: true } }, to: { select: { number: true } } } });
    if (!link) throw new ChangeError("Those changes are not linked.");
    await tx.changeLink.delete({ where: { fromId_toId: { fromId: link.fromId, toId: link.toId } } });
    const { changePrefix } = await getSetting("itsm", tx);
    await recordWork(tx, { kind: "change", id: link.toId }, actor, "change.parent_unlinked", { detail: `${changePrefix}${link.from.number}` });
    await recordWork(tx, { kind: "change", id: link.fromId }, actor, "change.child_unlinked", { detail: `${changePrefix}${link.to.number}` });
  });
}

/** Puts a release under a parent release (or takes it out with null). No cycles. */
export async function setParentRelease(id: string, parentId: string | null, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const self = await tx.release.findUnique({ where: { id }, select: { number: true, parentId: true } });
    if (!self) throw new ReleaseError("That release no longer exists.");
    const { releasePrefix } = await getSetting("itsm", tx);
    if (!parentId) {
      if (!self.parentId) return;
      await tx.release.update({ where: { id }, data: { parentId: null } });
      await recordWork(tx, { kind: "release", id }, actor, "release.parent_removed");
      await recordWork(tx, { kind: "release", id: self.parentId }, actor, "release.sub_removed", { detail: `${releasePrefix}${self.number}` });
      return;
    }
    if (parentId === id) throw new ReleaseError("A release cannot be its own parent.", { parent: ["That is this release."] });
    const parent = await tx.release.findUnique({ where: { id: parentId }, select: { number: true, isDeleted: true } });
    if (!parent || parent.isDeleted) throw new ReleaseError("That release no longer exists.", { parent: ["No such release."] });
    // Walk up from the new parent: meeting this release would make a loop.
    let cursor: string | null = parentId;
    for (let i = 0; cursor && i < 50; i++) {
      if (cursor === id) throw new ReleaseError("That release is already under this one.", { parent: ["Would make a loop."] });
      cursor = (await tx.release.findUnique({ where: { id: cursor }, select: { parentId: true } }))?.parentId ?? null;
    }
    await tx.release.update({ where: { id }, data: { parentId } });
    await recordWork(tx, { kind: "release", id }, actor, "release.parent_set", { detail: `${releasePrefix}${parent.number}` });
    await recordWork(tx, { kind: "release", id: parentId }, actor, "release.sub_added", { detail: `${releasePrefix}${self.number}` });
  });
}

export const RELEASE_PROBLEM_KINDS = { INITIATED: "Started this release", CAUSED: "Caused by this release" } as const;

/**
 * Associates a problem with a release. A problem has at most one release that caused it
 * (Phase 139): from the problem's own page (`replaceCause`) the new one takes the old one's
 * place; from a release page it is refused, since that would change another release.
 */
export async function linkReleaseProblem(releaseId: string, problemId: string, kind: keyof typeof RELEASE_PROBLEM_KINDS, actor: ReleaseActor, options: { replaceCause?: boolean } = {}) {
  await db.$transaction(async (tx) => {
    const problem = await tx.problem.findUnique({ where: { id: problemId }, select: { number: true, isDeleted: true, technicianId: true } });
    if (!problem || problem.isDeleted) throw new ReleaseError("That problem no longer exists.");
    const itsm = await getSetting("itsm", tx);
    if (kind === "CAUSED") {
      const others = await tx.releaseProblemLink.findMany({ where: { problemId, kind: "CAUSED", releaseId: { not: releaseId } }, select: { releaseId: true, release: { select: { number: true } } } });
      if (others.length && !options.replaceCause) {
        const ref = `${itsm.problemPrefix}${problem.number}`;
        throw new ReleaseError(`${ref} already names the release that caused it.`, {
          problem: [`${ref} is marked as caused by ${itsm.releasePrefix}${others[0].release.number}; change that on the problem.`],
          release: [`${ref} is marked as caused by ${itsm.releasePrefix}${others[0].release.number}.`],
        });
      }
      for (const o of others) {
        await tx.releaseProblemLink.delete({ where: { releaseId_problemId: { releaseId: o.releaseId, problemId } } });
        await notifyReleaseLink(tx, o.releaseId, "problem", false, `problem ${itsm.problemPrefix}${problem.number}`, problem.technicianId, actor);
        await recordWork(tx, { kind: "release", id: o.releaseId }, actor, "release.problem_unlinked");
        await recordWork(tx, { kind: "problem", id: problemId }, actor, "problem.release_unlinked");
      }
    }
    await tx.releaseProblemLink.upsert({ where: { releaseId_problemId: { releaseId, problemId } }, update: { kind }, create: { releaseId, problemId, kind } });
    const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true } });
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.problem_linked", { detail: `${itsm.problemPrefix}${problem.number}` });
    await recordWork(tx, { kind: "problem", id: problemId }, actor, "problem.release_linked", { detail: `${itsm.releasePrefix}${release.number}` });
    await notifyReleaseLink(tx, releaseId, "problem", true, `problem ${itsm.problemPrefix}${problem.number}`, problem.technicianId, actor);
  });
}

/** A history entry on a project (the project module keeps its own history). */
async function noteOnProject(tx: Parameters<typeof recordWork>[0], projectId: string, actor: ReleaseActor, action: string, detail: string) {
  await tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Project", entityId: projectId, changes: { detail } } });
}

/** Associates a project that started the release (the reference's "Projects that initiated release"). */
export async function linkReleaseProject(releaseId: string, projectId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const project = await tx.project.findUnique({ where: { id: projectId }, select: { number: true, isDeleted: true, ownerId: true } });
    if (!project || project.isDeleted) throw new ReleaseError("That project no longer exists.");
    await tx.releaseProjectLink.upsert({ where: { releaseId_projectId: { releaseId, projectId } }, update: {}, create: { releaseId, projectId } });
    const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true } });
    const ref = await projectRef(project.number);
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.project_linked", { detail: ref });
    await noteOnProject(tx, projectId, actor, "project.release_linked", `${(await getSetting("itsm", tx)).releasePrefix}${release.number}`);
    await notifyReleaseLink(tx, releaseId, "project", true, `project ${ref}`, project.ownerId, actor);
  });
}

export async function unlinkReleaseProject(releaseId: string, projectId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const n = await tx.releaseProjectLink.deleteMany({ where: { releaseId, projectId } });
    if (!n.count) throw new ReleaseError("That project is not linked.");
    const project = await tx.project.findUnique({ where: { id: projectId }, select: { number: true, ownerId: true } });
    const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true } });
    if (project) await notifyReleaseLink(tx, releaseId, "project", false, `project ${await projectRef(project.number)}`, project.ownerId, actor);
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.project_unlinked");
    await noteOnProject(tx, projectId, actor, "project.release_unlinked", `${(await getSetting("itsm", tx)).releasePrefix}${release.number}`);
  });
}

/** Associates a milestone that started the release (the reference's "Milestones that initiated release"). */
export async function linkReleaseMilestone(releaseId: string, milestoneId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    // Phase 190: held until the link is in, so the milestone cannot go to the trash (which drops its links) meanwhile.
    await tx.$queryRaw`SELECT id FROM "ProjectMilestone" WHERE id = ${milestoneId} FOR SHARE`;
    const m = await tx.projectMilestone.findUnique({ where: { id: milestoneId, ...LIVE_MILESTONE }, select: { title: true, ownerId: true, projectId: true, project: { select: { number: true, isDeleted: true } } } });
    if (!m || m.project.isDeleted) throw new ReleaseError("That milestone no longer exists.");
    await tx.releaseMilestoneLink.upsert({ where: { releaseId_milestoneId: { releaseId, milestoneId } }, update: {}, create: { releaseId, milestoneId } });
    const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true } });
    const what = `milestone ${m.title} (${await projectRef(m.project.number)})`;
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.milestone_linked", { detail: what.slice(10) });
    await noteOnProject(tx, m.projectId, actor, "project.milestone_release_linked", `${m.title} → ${(await getSetting("itsm", tx)).releasePrefix}${release.number}`);
    await notifyReleaseLink(tx, releaseId, "milestone", true, what, m.ownerId, actor);
  });
}

export async function unlinkReleaseMilestone(releaseId: string, milestoneId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const n = await tx.releaseMilestoneLink.deleteMany({ where: { releaseId, milestoneId } });
    if (!n.count) throw new ReleaseError("That milestone is not linked.");
    const m = await tx.projectMilestone.findUnique({ where: { id: milestoneId }, select: { title: true, ownerId: true, projectId: true, project: { select: { number: true } } } });
    const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true } });
    if (m) {
      await notifyReleaseLink(tx, releaseId, "milestone", false, `milestone ${m.title} (${await projectRef(m.project.number)})`, m.ownerId, actor);
      await noteOnProject(tx, m.projectId, actor, "project.milestone_release_unlinked", `${m.title} → ${(await getSetting("itsm", tx)).releasePrefix}${release.number}`);
    }
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.milestone_unlinked");
  });
}

export async function unlinkReleaseProblem(releaseId: string, problemId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const n = await tx.releaseProblemLink.deleteMany({ where: { releaseId, problemId } });
    if (!n.count) throw new ReleaseError("That problem is not linked.");
    const problem = await tx.problem.findUnique({ where: { id: problemId }, select: { number: true, technicianId: true } });
    if (problem) await notifyReleaseLink(tx, releaseId, "problem", false, `problem ${(await getSetting("itsm", tx)).problemPrefix}${problem.number}`, problem.technicianId, actor);
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.problem_unlinked");
    await recordWork(tx, { kind: "problem", id: problemId }, actor, "problem.release_unlinked");
  });
}
