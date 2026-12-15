// A release's approvals (the reference's Approvals under each stage): named levels with a rule
// and approvers, kept per stage and sent one after another while the release is in that stage.
// Every change goes through settleReleaseApprovals, which works out, from the current stage's
// levels in order, which one waits. A stage cannot be left while any of its levels waits or was
// rejected; delete a rejected level to go on. Levels of other stages keep their decisions.
// Approvers decide while the release is open and in the level's stage; delegates may decide for them.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { levelApprovalMail } from "@/lib/approval-mail";
import { levelOutcome, RULE_LABEL } from "@/lib/approval-rule";
import { db } from "@/lib/db";
import { actingForApproval, delegatesOf, type ApprovalScope } from "@/lib/delegation";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";
import { notifyReleaseApprovalActed, ReleaseError, type ReleaseActor } from "./service";
import { RELEASE_STAGE_KEYS, RELEASE_STAGE_LABEL } from "./stages";

type Tx = Prisma.TransactionClient;

/** The stages with Approvals: every one before Closure. */
export const APPROVAL_STAGES = RELEASE_STAGE_KEYS.filter((s) => s !== "closure");

/** A release whose approvals can be sent and decided: not in the trash, not completed. */
export const DECIDABLE_RELEASE: Prisma.ReleaseWhereInput = { isDeleted: false, completedAt: null };

export const ReleaseLevelSchema = z.object({
  stage: z.string().refine((s) => APPROVAL_STAGES.includes(s), { error: "Pick a stage." }),
  name: z.string().trim().min(1, { error: "Name the level." }).max(100),
  rule: z.enum(["ANYONE", "EVERYONE", "FIRST_RESPONSE"], { error: "Pick a rule." }),
  approvers: z.array(z.string().min(1)).min(1, { error: "Pick at least one approver." }).max(20, { error: "At most 20 approvers." }),
});

const owner = (releaseId: string) => ({ kind: "release" as const, id: releaseId });

export async function releaseLink(tx: Tx, releaseId: string) {
  const [r, itsm] = await Promise.all([tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { number: true, title: true } }), getSetting("itsm", tx)]);
  return { number: r.number, ref: `${itsm.releasePrefix}${r.number}`, title: r.title, url: `${appUrl()}/releases/${r.number}?tab=stages` };
}

/**
 * Sends the current stage's first waiting level (once), and keeps every other level unsent: only
 * the current stage's levels wait, one at a time, and none after a rejected one.
 */
export async function settleReleaseApprovals(tx: Tx, releaseId: string, actor: ReleaseActor) {
  const release = await tx.release.findUniqueOrThrow({ where: { id: releaseId }, select: { stage: true, isDeleted: true, completedAt: true } });
  const levels = await tx.releaseApprovalLevel.findMany({
    where: { releaseId, stage: release.stage },
    orderBy: { position: "asc" },
    include: { approvals: { include: { approver: { select: { id: true, email: true, isActive: true } } } } },
  });
  const open = !release.isDeleted && !release.completedAt;
  const rejected = levels.some((l) => l.status === "REJECTED");
  const waiting = rejected || !open ? null : (levels.find((l) => l.status === "PENDING") ?? null);
  await tx.releaseApprovalLevel.updateMany({ where: { releaseId, isActive: true, ...(waiting ? { id: { not: waiting.id } } : {}) }, data: { isActive: false } });
  if (!waiting || waiting.isActive) return;
  await tx.releaseApprovalLevel.update({ where: { id: waiting.id }, data: { isActive: true, sentAt: new Date() } });
  await recordWork(tx, owner(releaseId), actor, "release.approval_sent", { detail: `${RELEASE_STAGE_LABEL[waiting.stage]}: ${waiting.name}` });
  const link = await releaseLink(tx, releaseId);
  const approvers = waiting.approvals.filter((a) => a.status === "PENDING" && a.approver.isActive).map((a) => a.approver);
  const delegates = await delegatesOf(tx, approvers.map((a) => a.id));
  const to = [...new Set([...approvers.map((a) => a.email), ...delegates.map((d) => d.email)])];
  if (to.length) {
    // Phase 348: with Approve and Reject buttons, as request approval emails (Phase 343).
    const mail = levelApprovalMail({
      kind: "release",
      number: link.number,
      ref: link.ref,
      recordUrl: link.url,
      subject: `Approval needed: ${link.ref} ${link.title}`.slice(0, 250),
      lead: `${actor.name ?? "Someone"} asks for your approval of ${link.ref} "${link.title}" at the ${RELEASE_STAGE_LABEL[waiting.stage]} stage (${waiting.name}, ${RULE_LABEL[waiting.rule].toLowerCase()}).`,
    });
    await enqueueEmail({ to, ...mail, entityType: "Release", entityId: releaseId }, tx);
  }
}

/** Why the release cannot leave its stage for its approvals, or null when they allow it. */
export async function approvalsHoldingStage(tx: Tx, releaseId: string, stage: string) {
  const levels = await tx.releaseApprovalLevel.findMany({ where: { releaseId, stage }, select: { status: true } });
  if (levels.some((l) => l.status === "REJECTED")) return `The ${RELEASE_STAGE_LABEL[stage]} stage's approval was rejected. Delete the rejected level to go on.`;
  if (levels.some((l) => l.status === "PENDING")) return `The ${RELEASE_STAGE_LABEL[stage]} stage waits for its approvals.`;
  return null;
}

/** "Save and Send": a new level after the stage's others; sent when the release is in that stage and it is the first one waiting. */
export async function addReleaseApprovalLevel(releaseId: string, input: z.input<typeof ReleaseLevelSchema>, actor: ReleaseActor) {
  const r = ReleaseLevelSchema.safeParse(input);
  if (!r.success) throw new ReleaseError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const approverIds = [...new Set(r.data.approvers)];
  return db.$transaction(async (tx) => {
    const release = await tx.release.findFirst({ where: { AND: [DECIDABLE_RELEASE, { id: releaseId }] }, select: { stage: true } });
    if (!release) throw new ReleaseError("This release is closed or in the trash.");
    // A stage already passed has had its say.
    if (RELEASE_STAGE_KEYS.indexOf(r.data.stage) < RELEASE_STAGE_KEYS.indexOf(release.stage)) throw new ReleaseError("Add approvals to the current stage or a later one.");
    const people = await tx.user.findMany({ where: { id: { in: approverIds }, isActive: true, userType: "TECHNICIAN" }, select: { id: true } });
    if (people.length !== approverIds.length) throw new ReleaseError("Pick active technicians as approvers.", { approvers: ["Pick active technicians as approvers."] });
    if (await tx.releaseApprovalLevel.count({ where: { releaseId, stage: r.data.stage, status: "REJECTED" } })) {
      throw new ReleaseError("This stage's approval was rejected. Delete the rejected level to start again.");
    }
    const last = await tx.releaseApprovalLevel.aggregate({ where: { releaseId, stage: r.data.stage }, _max: { position: true } });
    const level = await tx.releaseApprovalLevel.create({
      data: { releaseId, stage: r.data.stage, position: (last._max.position ?? 0) + 1, name: r.data.name, rule: r.data.rule, createdById: actor.id, approvals: { create: approverIds.map((approverId) => ({ approverId })) } },
    });
    await recordWork(tx, owner(releaseId), actor, "release.approval_level_added", { detail: `${RELEASE_STAGE_LABEL[level.stage]}: ${level.name} (${RULE_LABEL[level.rule]})` });
    await settleReleaseApprovals(tx, releaseId, actor);
    return level;
  });
}

/** Removes a level not yet approved; the stage's next one is then sent. */
export async function deleteReleaseApprovalLevel(releaseId: string, levelId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const level = await tx.releaseApprovalLevel.findFirst({ where: { id: levelId, releaseId } });
    if (!level) throw new ReleaseError("That approval level no longer exists.");
    if (level.status === "APPROVED") throw new ReleaseError("An approved level stays on record.");
    await tx.releaseApprovalLevel.delete({ where: { id: levelId } });
    await recordWork(tx, owner(releaseId), actor, "release.approval_level_deleted", { detail: `${RELEASE_STAGE_LABEL[level.stage]}: ${level.name}` });
    await settleReleaseApprovals(tx, releaseId, actor);
  });
}

/** An approver (or their delegate) approves or rejects; the level follows its rule, and the release manager and engineer hear of it. */
export async function decideReleaseApproval(approvalId: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const approval = await tx.releaseApproval.findUnique({ where: { id: approvalId }, include: { level: { include: { release: { select: { id: true, stage: true, isDeleted: true, completedAt: true } } } } } });
    if (!approval) throw new ReleaseError("That approval no longer exists.");
    // Phase 262: its ad-hoc delegate decides it too, on the approver's behalf.
    const acting = await actingForApproval(tx, approval, actor.id);
    if (!acting) throw new ReleaseError("This approval is assigned to someone else.");
    const level = approval.level;
    if (approval.status !== "PENDING" || level.status !== "PENDING" || !level.isActive) throw new ReleaseError("This approval is no longer waiting for you.");
    if (level.release.isDeleted || level.release.completedAt || level.release.stage !== level.stage) throw new ReleaseError("This release is no longer waiting for this approval.");
    if ((await getSetting("approvals", tx)).requireComments && !comment?.trim()) throw new ReleaseError("Add a comment.", { comment: ["Add a comment."] });

    const claim = await tx.releaseApproval.updateMany({ where: { id: approvalId, status: "PENDING" }, data: { status: decision, comment: comment?.trim() || null, actedAt: new Date() } });
    if (claim.count === 0) throw new ReleaseError("This approval is no longer waiting for you.");
    const what = `${decision === "APPROVED" ? "approved" : "rejected"} "${level.name}" at the ${RELEASE_STAGE_LABEL[level.stage]} stage`;
    await recordWork(tx, owner(level.releaseId), actor, `release.approval_${decision.toLowerCase()}`, {
      detail: [`${RELEASE_STAGE_LABEL[level.stage]}: ${level.name}`, comment?.trim(), acting.onBehalfOf ? `on behalf of ${acting.onBehalfOf}` : null].filter(Boolean).join(" · "),
    });
    await notifyReleaseApprovalActed(tx, level.releaseId, what, comment, actor);

    const all = await tx.releaseApproval.findMany({ where: { levelId: level.id }, select: { status: true } });
    const outcome = levelOutcome(level.rule, decision, all.map((a) => a.status));
    if (outcome) {
      const done = await tx.releaseApprovalLevel.updateMany({ where: { id: level.id, status: "PENDING" }, data: { status: outcome, isActive: false, decidedAt: new Date() } });
      if (done.count) await settleReleaseApprovals(tx, level.releaseId, actor);
    }
  });
}

/** The release's levels for the stage cards, stage by stage. */
export const releaseApprovalLevels = (releaseId: string) =>
  db.releaseApprovalLevel.findMany({
    where: { releaseId },
    orderBy: [{ stage: "asc" }, { position: "asc" }],
    include: {
      createdBy: { select: { name: true } },
      approvals: { orderBy: { createdAt: "asc" }, include: { approver: { select: { id: true, name: true } }, delegatedTo: { select: { name: true } } } },
    },
  });

/** Phase 262: release approvals waiting, within a person's scope (approvalScopeFor: theirs, those they cover, those delegated to them). */
export function pendingReleaseApprovalWhereIn(scope: ApprovalScope): Prisma.ReleaseApprovalWhereInput {
  return { AND: [scope, { status: "PENDING", level: { isActive: true, status: "PENDING", release: DECIDABLE_RELEASE } }] };
}
