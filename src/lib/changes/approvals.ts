// A change's approvals (the reference's Approvals under each stage): named levels with a rule
// and approvers, kept per stage and sent one after another while the change is in that stage.
// Every change goes through settleChangeApprovals, which works out, from the current stage's
// levels in order, which one waits. A stage cannot be left while any of its levels waits or was
// rejected; delete a rejected level to go on. The CAB stage keeps CAB voting, so it has no
// levels; Close has none either. Approvers decide while the change is open and in the level's
// stage; delegates may decide for them. Shaped as the release approvals (releases/approvals.ts).
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { levelApprovalMail } from "@/lib/approval-mail";
import { levelOutcome, RULE_LABEL } from "@/lib/approval-rule";
import { db } from "@/lib/db";
import { actingForApproval, delegatesOf, type ApprovalScope } from "@/lib/delegation";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";
import { ChangeError, flowApprovalDecided, notifyChangeApprovalActed, type ChangeActor } from "./service";
import { CHANGE_STAGE_LABEL, CHANGE_STAGES } from "./stages";

type Tx = Prisma.TransactionClient;

/** The stages with Approvals: all but CAB evaluation (CAB voting) and Close. */
export const CHANGE_APPROVAL_STAGES: string[] = CHANGE_STAGES.map((s) => s.key).filter((s) => s !== "cab" && s !== "close");

/** A change whose approvals can be sent and decided: not in the trash, not closed. */
export const DECIDABLE_CHANGE: Prisma.ChangeWhereInput = { isDeleted: false, completedAt: null };

export const ChangeLevelSchema = z.object({
  stage: z.string().refine((s) => CHANGE_APPROVAL_STAGES.includes(s), { error: "Pick a stage." }),
  name: z.string().trim().min(1, { error: "Name the level." }).max(100),
  rule: z.enum(["ANYONE", "EVERYONE", "FIRST_RESPONSE"], { error: "Pick a rule." }),
  approvers: z.array(z.string().min(1)).min(1, { error: "Pick at least one approver." }).max(20, { error: "At most 20 approvers." }),
});

const owner = (changeId: string) => ({ kind: "change" as const, id: changeId });

export async function changeLink(tx: Tx, changeId: string) {
  const [c, itsm] = await Promise.all([tx.change.findUniqueOrThrow({ where: { id: changeId }, select: { number: true, title: true } }), getSetting("itsm", tx)]);
  return { number: c.number, ref: `${itsm.changePrefix}${c.number}`, title: c.title, url: `${appUrl()}/changes/${c.number}?tab=stages` };
}

/** Sends the current stage's first waiting level (once), and keeps every other level unsent. */
export async function settleChangeApprovals(tx: Tx, changeId: string, actor: ChangeActor) {
  const change = await tx.change.findUniqueOrThrow({ where: { id: changeId }, select: { stage: true, isDeleted: true, completedAt: true } });
  const levels = await tx.changeApprovalLevel.findMany({
    where: { changeId, stage: change.stage },
    orderBy: { position: "asc" },
    include: { approvals: { include: { approver: { select: { id: true, email: true, isActive: true } } } } },
  });
  const open = !change.isDeleted && !change.completedAt;
  // Phase 404: a workflow step's own approval, once rejected, sends the change where the step says; it holds nothing up.
  const rejected = levels.some((l) => l.status === "REJECTED" && !l.flowStepId);
  const waiting = rejected || !open ? null : (levels.find((l) => l.status === "PENDING") ?? null);
  await tx.changeApprovalLevel.updateMany({ where: { changeId, isActive: true, ...(waiting ? { id: { not: waiting.id } } : {}) }, data: { isActive: false } });
  if (!waiting || waiting.isActive) return;
  await tx.changeApprovalLevel.update({ where: { id: waiting.id }, data: { isActive: true, sentAt: new Date() } });
  await recordWork(tx, owner(changeId), actor, "change.approval_sent", { detail: `${CHANGE_STAGE_LABEL[waiting.stage]}: ${waiting.name}` });
  const link = await changeLink(tx, changeId);
  const approvers = waiting.approvals.filter((a) => a.status === "PENDING" && a.approver.isActive).map((a) => a.approver);
  const delegates = await delegatesOf(tx, approvers.map((a) => a.id));
  const to = [...new Set([...approvers.map((a) => a.email), ...delegates.map((d) => d.email)])];
  if (to.length) {
    // Phase 348: with Approve and Reject buttons, as request approval emails (Phase 343).
    const mail = levelApprovalMail({
      kind: "change",
      number: link.number,
      ref: link.ref,
      recordUrl: link.url,
      subject: `Approval needed: ${link.ref} ${link.title}`.slice(0, 250),
      lead: `${actor.name ?? "Someone"} asks for your approval of ${link.ref} "${link.title}" at the ${CHANGE_STAGE_LABEL[waiting.stage]} stage (${waiting.name}, ${RULE_LABEL[waiting.rule].toLowerCase()}).`,
    });
    await enqueueEmail({ to, ...mail, entityType: "Change", entityId: changeId }, tx);
  }
}

/** Why the change cannot leave its stage for its approvals, or null when they allow it. */
export async function changeApprovalsHoldingStage(tx: Tx, changeId: string, stage: string) {
  // Phase 404: a workflow step's approval decides where its own status leads, not whether the stage may be left.
  const levels = await tx.changeApprovalLevel.findMany({ where: { changeId, stage, flowStepId: null }, select: { status: true } });
  if (levels.some((l) => l.status === "REJECTED")) return `The ${CHANGE_STAGE_LABEL[stage]} stage's approval was rejected. Delete the rejected level to go on.`;
  if (levels.some((l) => l.status === "PENDING")) return `The ${CHANGE_STAGE_LABEL[stage]} stage waits for its approvals.`;
  return null;
}

/** "Save and Send": a new level after the stage's others; sent when the change is in that stage and it is the first one waiting. */
export async function addChangeApprovalLevel(changeId: string, input: z.input<typeof ChangeLevelSchema>, actor: ChangeActor) {
  const r = ChangeLevelSchema.safeParse(input);
  if (!r.success) throw new ChangeError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const approverIds = [...new Set(r.data.approvers)];
  return db.$transaction(async (tx) => {
    const change = await tx.change.findFirst({ where: { AND: [DECIDABLE_CHANGE, { id: changeId }] }, select: { stage: true, workflow: { select: { stages: true } } } });
    if (!change) throw new ChangeError("This change is closed or in the trash.");
    const stages = change.workflow.stages;
    if (!stages.includes(r.data.stage)) throw new ChangeError("This change's workflow has no such stage.");
    if (stages.indexOf(r.data.stage) < stages.indexOf(change.stage)) throw new ChangeError("Add approvals to the current stage or a later one.");
    const people = await tx.user.findMany({ where: { id: { in: approverIds }, isActive: true, userType: "TECHNICIAN" }, select: { id: true } });
    if (people.length !== approverIds.length) throw new ChangeError("Pick active technicians as approvers.", { approvers: ["Pick active technicians as approvers."] });
    if (await tx.changeApprovalLevel.count({ where: { changeId, stage: r.data.stage, status: "REJECTED", flowStepId: null } })) {
      throw new ChangeError("This stage's approval was rejected. Delete the rejected level to start again.");
    }
    const last = await tx.changeApprovalLevel.aggregate({ where: { changeId, stage: r.data.stage }, _max: { position: true } });
    const level = await tx.changeApprovalLevel.create({
      data: { changeId, stage: r.data.stage, position: (last._max.position ?? 0) + 1, name: r.data.name, rule: r.data.rule, createdById: actor.id, approvals: { create: approverIds.map((approverId) => ({ approverId })) } },
    });
    await recordWork(tx, owner(changeId), actor, "change.approval_level_added", { detail: `${CHANGE_STAGE_LABEL[level.stage]}: ${level.name} (${RULE_LABEL[level.rule]})` });
    await settleChangeApprovals(tx, changeId, actor);
    return level;
  });
}

/** Removes a level not yet approved; the stage's next one is then sent. */
export async function deleteChangeApprovalLevel(changeId: string, levelId: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const level = await tx.changeApprovalLevel.findFirst({ where: { id: levelId, changeId } });
    if (!level) throw new ChangeError("That approval level no longer exists.");
    if (level.status === "APPROVED") throw new ChangeError("An approved level stays on record.");
    await tx.changeApprovalLevel.delete({ where: { id: levelId } });
    await recordWork(tx, owner(changeId), actor, "change.approval_level_deleted", { detail: `${CHANGE_STAGE_LABEL[level.stage]}: ${level.name}` });
    await settleChangeApprovals(tx, changeId, actor);
  });
}

/** An approver (or their delegate) approves or rejects; the level follows its rule, and the change's people hear of it. */
export async function decideChangeApproval(approvalId: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const approval = await tx.changeApproval.findUnique({ where: { id: approvalId }, include: { level: { include: { change: { select: { id: true, stage: true, isDeleted: true, completedAt: true } } } } } });
    if (!approval) throw new ChangeError("That approval no longer exists.");
    // Phase 262: its ad-hoc delegate decides it too, on the approver's behalf.
    const acting = await actingForApproval(tx, approval, actor.id);
    if (!acting) throw new ChangeError("This approval is assigned to someone else.");
    const level = approval.level;
    if (approval.status !== "PENDING" || level.status !== "PENDING" || !level.isActive) throw new ChangeError("This approval is no longer waiting for you.");
    if (level.change.isDeleted || level.change.completedAt || level.change.stage !== level.stage) throw new ChangeError("This change is no longer waiting for this approval.");
    if ((await getSetting("approvals", tx)).requireComments && !comment?.trim()) throw new ChangeError("Add a comment.", { comment: ["Add a comment."] });

    const claim = await tx.changeApproval.updateMany({ where: { id: approvalId, status: "PENDING" }, data: { status: decision, comment: comment?.trim() || null, actedAt: new Date() } });
    if (claim.count === 0) throw new ChangeError("This approval is no longer waiting for you.");
    await recordWork(tx, owner(level.changeId), actor, `change.approval_${decision.toLowerCase()}`, {
      detail: [`${CHANGE_STAGE_LABEL[level.stage]}: ${level.name}`, comment?.trim(), acting.onBehalfOf ? `on behalf of ${acting.onBehalfOf}` : null].filter(Boolean).join(" · "),
    });
    await notifyChangeApprovalActed(tx, level.changeId, `${decision === "APPROVED" ? "approved" : "rejected"} "${level.name}" at the ${CHANGE_STAGE_LABEL[level.stage]} stage`, comment?.trim() || null, actor);

    const all = await tx.changeApproval.findMany({ where: { levelId: level.id }, select: { status: true } });
    const outcome = levelOutcome(level.rule, decision, all.map((a) => a.status));
    if (outcome) {
      const done = await tx.changeApprovalLevel.updateMany({ where: { id: level.id, status: "PENDING" }, data: { status: outcome, isActive: false, decidedAt: new Date() } });
      if (done.count) await settleChangeApprovals(tx, level.changeId, actor);
      // Phase 404: asked by a step of the change's workflow, so its outcome moves the change.
      if (done.count) await flowApprovalDecided(tx, level, outcome, actor);
    }
  });
}

/** The change's levels for the stage cards. */
export const changeApprovalLevels = (changeId: string) =>
  db.changeApprovalLevel.findMany({
    where: { changeId },
    orderBy: [{ stage: "asc" }, { position: "asc" }],
    include: {
      createdBy: { select: { name: true } },
      approvals: { orderBy: { createdAt: "asc" }, include: { approver: { select: { id: true, name: true } }, delegatedTo: { select: { name: true } } } },
    },
  });

/** Phase 262: change approvals waiting, within a person's scope (approvalScopeFor: theirs, those they cover, those delegated to them). */
export function pendingChangeApprovalWhereIn(scope: ApprovalScope): Prisma.ChangeApprovalWhereInput {
  return { AND: [scope, { status: "PENDING", level: { isActive: true, status: "PENDING", change: DECIDABLE_CHANGE } }] };
}
