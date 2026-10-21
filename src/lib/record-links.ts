import { notifyReleaseLink } from "@/lib/releases/service";
// Links between ITSM records added in Phase 35: changes linked to changes, sub releases under
// a parent release, and problems associated with a release. Callers check that the user may
// edit the record and see the other one; history is written on both ends.
import { db } from "@/lib/db";
import { ChangeError, type ChangeActor } from "@/lib/changes/service";
import { ReleaseError, type ReleaseActor } from "@/lib/releases/service";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";

/** Links two changes (either direction counts as the same link). */
export async function linkChanges(fromId: string, toId: string, actor: ChangeActor) {
  if (fromId === toId) throw new ChangeError("A change cannot be linked to itself.", { change: ["That is this change."] });
  await db.$transaction(async (tx) => {
    const other = await tx.change.findUnique({ where: { id: toId }, select: { number: true, isDeleted: true } });
    if (!other || other.isDeleted) throw new ChangeError("That change no longer exists.");
    const exists = await tx.changeLink.findFirst({ where: { OR: [{ fromId, toId }, { fromId: toId, toId: fromId }] } });
    if (exists) throw new ChangeError("Those changes are already linked.", { change: ["Already linked."] });
    await tx.changeLink.create({ data: { fromId, toId } });
    const { changePrefix } = await getSetting("itsm", tx);
    const self = await tx.change.findUniqueOrThrow({ where: { id: fromId }, select: { number: true } });
    await recordWork(tx, { kind: "change", id: fromId }, actor, "change.change_linked", { detail: `${changePrefix}${other.number}` });
    await recordWork(tx, { kind: "change", id: toId }, actor, "change.change_linked", { detail: `${changePrefix}${self.number}` });
  });
}

export async function unlinkChanges(aId: string, bId: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const n = await tx.changeLink.deleteMany({ where: { OR: [{ fromId: aId, toId: bId }, { fromId: bId, toId: aId }] } });
    if (!n.count) throw new ChangeError("Those changes are not linked.");
    await recordWork(tx, { kind: "change", id: aId }, actor, "change.change_unlinked");
    await recordWork(tx, { kind: "change", id: bId }, actor, "change.change_unlinked");
  });
}

/** The changes linked to this one, in both directions. */
export async function linkedChangeIds(id: string) {
  const rows = await db.changeLink.findMany({ where: { OR: [{ fromId: id }, { toId: id }] }, select: { fromId: true, toId: true } });
  return rows.map((r) => (r.fromId === id ? r.toId : r.fromId));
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

/** Associates a problem with a release. */
export async function linkReleaseProblem(releaseId: string, problemId: string, kind: keyof typeof RELEASE_PROBLEM_KINDS, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const problem = await tx.problem.findUnique({ where: { id: problemId }, select: { number: true, isDeleted: true, technicianId: true } });
    if (!problem || problem.isDeleted) throw new ReleaseError("That problem no longer exists.");
    await tx.releaseProblemLink.upsert({ where: { releaseId_problemId: { releaseId, problemId } }, update: { kind }, create: { releaseId, problemId, kind } });
    const itsm = await getSetting("itsm", tx);
    const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true } });
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.problem_linked", { detail: `${itsm.problemPrefix}${problem.number}` });
    await recordWork(tx, { kind: "problem", id: problemId }, actor, "problem.release_linked", { detail: `${itsm.releasePrefix}${release.number}` });
    await notifyReleaseLink(tx, releaseId, "problem", true, `problem ${itsm.problemPrefix}${problem.number}`, problem.technicianId, actor);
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
