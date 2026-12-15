// A problem's approvals (its Approvals tab): named levels with a rule and approvers, sent one
// after another. Every change goes through settleProblemApproval, which works out from the
// levels, in order, which one is waiting and what the problem's approval status is.
//
// Rules: Anyone - one approval approves the level, one rejection rejects it. Everyone - all
// must approve, any rejection rejects. First response - the first decision decides.
// A rejected level rejects the problem's approval and nothing after it is sent; delete the
// rejected level to go on. Approvers decide while the problem is open (not deleted, resolved,
// closed or canceled); their delegates may decide for them.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { levelApprovalMail } from "@/lib/approval-mail";
import { levelOutcome, RULE_LABEL, type LevelRule } from "@/lib/approval-rule";
import { db } from "@/lib/db";
import { actingForApproval, delegatesOf, type ApprovalScope } from "@/lib/delegation";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";
import { ProblemError, type ProblemActor } from "./service";

type Tx = Prisma.TransactionClient;

export { RULE_LABEL } from "@/lib/approval-rule";
export type ApprovalRuleKey = LevelRule;

/** A problem an approval can still be sent or decided on. */
export const DECIDABLE_PROBLEM: Prisma.ProblemWhereInput = { isDeleted: false, status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } };
export const isProblemDecidable = (p: { isDeleted: boolean; status: string }) => !p.isDeleted && !["RESOLVED", "CLOSED", "CANCELLED"].includes(p.status);

export const LevelSchema = z.object({
  name: z.string().trim().min(1, { error: "Name the level." }).max(100),
  rule: z.enum(["ANYONE", "EVERYONE", "FIRST_RESPONSE"], { error: "Pick a rule." }),
  approvers: z.array(z.string().min(1)).min(1, { error: "Pick at least one approver." }).max(20, { error: "At most 20 approvers." }),
});

const asWorkActor = (a: ProblemActor) => ({ id: a.id, type: a.type, name: a.name });

export async function problemLink(tx: Tx, problemId: string) {
  const [p, itsm] = await Promise.all([tx.problem.findUniqueOrThrow({ where: { id: problemId }, select: { number: true, title: true, technician: { select: { email: true, isActive: true } } } }), getSetting("itsm", tx)]);
  return { number: p.number, ref: `${itsm.problemPrefix}${p.number}`, title: p.title, url: `${appUrl()}/problems/${p.number}?tab=approvals`, technician: p.technician?.isActive ? p.technician.email : null };
}

/**
 * Works out the waiting level and the problem's approval status from its levels, sends the
 * level that has just become the waiting one, and tells the technician and the people who
 * added levels when the approval as a whole is approved or rejected.
 */
export async function settleProblemApproval(tx: Tx, problemId: string, actor: ProblemActor) {
  const [problem, levels] = await Promise.all([
    tx.problem.findUniqueOrThrow({ where: { id: problemId }, select: { approvalStatus: true, isDeleted: true, status: true } }),
    tx.problemApprovalLevel.findMany({ where: { problemId }, orderBy: { position: "asc" }, include: { approvals: { include: { approver: { select: { id: true, email: true, isActive: true } } } } } }),
  ]);
  let status: "NOT_CONFIGURED" | "PENDING" | "APPROVED" | "REJECTED" = "NOT_CONFIGURED";
  if (levels.length) {
    const rejectedAt = levels.findIndex((l) => l.status === "REJECTED");
    if (rejectedAt >= 0) {
      status = "REJECTED";
      // Nothing after a rejection waits.
      await tx.problemApprovalLevel.updateMany({ where: { problemId, status: "PENDING", isActive: true }, data: { isActive: false } });
    } else {
      const waiting = levels.find((l) => l.status === "PENDING");
      if (!waiting) status = "APPROVED";
      else {
        status = "PENDING";
        // Only the first waiting level is live, and only while the problem is open.
        await tx.problemApprovalLevel.updateMany({ where: { problemId, isActive: true, id: { not: waiting.id } }, data: { isActive: false } });
        if (!waiting.isActive && isProblemDecidable(problem)) {
          await tx.problemApprovalLevel.update({ where: { id: waiting.id }, data: { isActive: true, sentAt: new Date() } });
          await recordWork(tx, { kind: "problem", id: problemId }, asWorkActor(actor), "approval.sent", { detail: waiting.name });
          const link = await problemLink(tx, problemId);
          const approvers = waiting.approvals.filter((a) => a.status === "PENDING" && a.approver.isActive).map((a) => a.approver);
          const delegates = await delegatesOf(tx, approvers.map((a) => a.id));
          const to = [...new Set([...approvers.map((a) => a.email), ...delegates.map((d) => d.email)])];
          if (to.length) {
            // Phase 348: with Approve and Reject buttons, as request approval emails (Phase 343).
            const mail = levelApprovalMail({
              kind: "problem",
              number: link.number,
              ref: link.ref,
              recordUrl: link.url,
              subject: `Approval needed: ${link.ref} ${link.title}`.slice(0, 250),
              lead: `${actor.name ?? "Someone"} asks for your approval of ${link.ref} "${link.title}" (${waiting.name}, ${RULE_LABEL[waiting.rule].toLowerCase()}).`,
            });
            await enqueueEmail({ to, ...mail, entityType: "Problem", entityId: problemId }, tx);
          }
        }
      }
    }
  }
  if (status !== problem.approvalStatus) {
    await tx.problem.update({ where: { id: problemId }, data: { approvalStatus: status } });
    if (status === "APPROVED" || status === "REJECTED") {
      const link = await problemLink(tx, problemId);
      const adders = await tx.user.findMany({ where: { id: { in: levels.map((l) => l.createdById).filter((x): x is string => Boolean(x)) }, isActive: true }, select: { email: true } });
      const to = [...new Set([...(link.technician ? [link.technician] : []), ...adders.map((u) => u.email)])];
      if (to.length) {
        await enqueueEmail(
          { to, subject: `Approval ${status.toLowerCase()}: ${link.ref} ${link.title}`.slice(0, 250), text: `The approval of ${link.ref} "${link.title}" was ${status.toLowerCase()}.\n\n${link.url}`, entityType: "Problem", entityId: problemId },
          tx,
        );
      }
    }
  }
  return status;
}

/** "Save and Send": a new level after the others; it is sent when it is the first one waiting. */
export async function addApprovalLevel(problemId: string, input: z.input<typeof LevelSchema>, actor: ProblemActor) {
  const r = LevelSchema.safeParse(input);
  if (!r.success) throw new ProblemError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const approverIds = [...new Set(r.data.approvers)];
  return db.$transaction(async (tx) => {
    const problem = await tx.problem.findUnique({ where: { id: problemId }, select: { isDeleted: true, status: true } });
    if (!problem || !isProblemDecidable(problem)) throw new ProblemError("Reopen the problem to send it for approval.");
    // Approvers are active technicians; anything else posted is refused.
    const people = await tx.user.findMany({ where: { id: { in: approverIds }, isActive: true, userType: "TECHNICIAN" }, select: { id: true } });
    if (people.length !== approverIds.length) throw new ProblemError("Pick active technicians as approvers.", { approvers: ["Pick active technicians as approvers."] });
    if (await tx.problemApprovalLevel.count({ where: { problemId, status: "REJECTED" } })) {
      throw new ProblemError("The approval was rejected. Delete the rejected level to start again.");
    }
    const last = await tx.problemApprovalLevel.aggregate({ where: { problemId }, _max: { position: true } });
    const level = await tx.problemApprovalLevel.create({
      data: { problemId, position: (last._max.position ?? 0) + 1, name: r.data.name, rule: r.data.rule, createdById: actor.id, approvals: { create: approverIds.map((approverId) => ({ approverId })) } },
    });
    await recordWork(tx, { kind: "problem", id: problemId }, asWorkActor(actor), "approval.level_added", { detail: `${level.name} (${RULE_LABEL[level.rule]})` });
    await settleProblemApproval(tx, problemId, actor);
    return level;
  });
}

/** Removes a level not yet approved (waiting, not sent, or rejected); the next one is then sent. */
export async function deleteApprovalLevel(problemId: string, levelId: string, actor: ProblemActor) {
  await db.$transaction(async (tx) => {
    const level = await tx.problemApprovalLevel.findFirst({ where: { id: levelId, problemId } });
    if (!level) throw new ProblemError("That approval level no longer exists.");
    if (level.status === "APPROVED") throw new ProblemError("An approved level stays on record.");
    await tx.problemApprovalLevel.delete({ where: { id: levelId } });
    await recordWork(tx, { kind: "problem", id: problemId }, asWorkActor(actor), "approval.level_deleted", { detail: level.name });
    await settleProblemApproval(tx, problemId, actor);
  });
}

/** An approver (or their delegate) approves or rejects; the level and the problem follow its rule. */
export async function decideProblemApproval(approvalId: string, decision: "APPROVED" | "REJECTED", comment: string | null, actor: ProblemActor) {
  await db.$transaction(async (tx) => {
    const approval = await tx.problemApproval.findUnique({ where: { id: approvalId }, include: { level: { include: { problem: { select: { id: true, isDeleted: true, status: true } } } } } });
    if (!approval) throw new ProblemError("That approval no longer exists.");
    // Phase 262: its ad-hoc delegate decides it too, on the approver's behalf.
    const acting = await actingForApproval(tx, approval, actor.id);
    if (!acting) throw new ProblemError("This approval is assigned to someone else.");
    const level = approval.level;
    if (approval.status !== "PENDING" || level.status !== "PENDING" || !level.isActive) throw new ProblemError("This approval is no longer waiting for you.");
    if (!isProblemDecidable(level.problem)) throw new ProblemError("This problem is no longer waiting for approval.");
    if ((await getSetting("approvals", tx)).requireComments && !comment?.trim()) throw new ProblemError("Add a comment.", { comment: ["Add a comment."] });

    // Claimed with a guard, so two people acting at once cannot both decide it.
    const claim = await tx.problemApproval.updateMany({ where: { id: approvalId, status: "PENDING" }, data: { status: decision, comment: comment?.trim() || null, actedAt: new Date() } });
    if (claim.count === 0) throw new ProblemError("This approval is no longer waiting for you.");
    await recordWork(tx, { kind: "problem", id: level.problemId }, asWorkActor(actor), `approval.${decision.toLowerCase()}`, {
      detail: [level.name, comment?.trim(), acting.onBehalfOf ? `on behalf of ${acting.onBehalfOf}` : null].filter(Boolean).join(" · "),
    });

    const all = await tx.problemApproval.findMany({ where: { levelId: level.id }, select: { status: true } });
    const outcome = levelOutcome(level.rule, decision, all.map((a) => a.status));
    if (outcome) {
      const done = await tx.problemApprovalLevel.updateMany({ where: { id: level.id, status: "PENDING" }, data: { status: outcome, isActive: false, decidedAt: new Date() } });
      if (done.count) await settleProblemApproval(tx, level.problemId, actor);
    }
  });
}

/** The problem's levels for its Approvals tab. */
export const problemApprovalLevels = (problemId: string) =>
  db.problemApprovalLevel.findMany({
    where: { problemId },
    orderBy: { position: "asc" },
    include: {
      createdBy: { select: { name: true } },
      approvals: { orderBy: { createdAt: "asc" }, include: { approver: { select: { id: true, name: true } }, delegatedTo: { select: { name: true } } } },
    },
  });

/** Phase 262: problem approvals waiting, within a person's scope (approvalScopeFor: theirs, those they cover, those delegated to them). */
export function pendingProblemApprovalWhereIn(scope: ApprovalScope): Prisma.ProblemApprovalWhereInput {
  return { AND: [scope, { status: "PENDING", level: { isActive: true, status: "PENDING", problem: DECIDABLE_PROBLEM } }] };
}
