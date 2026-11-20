// Need more info: an approver (or someone deciding for them) asks the requester a question
// before deciding. The approval stays pending and can still be decided without an answer.
// The requester answers on their request; the answer is kept on the approval and in the
// history, never as a requester message (that would reopen the request and mail as a reply).
// Change and CAB approvals do not have it.
import { actingForApproval } from "@/lib/delegation";
import { db } from "@/lib/db";
import { DECIDABLE_REQUEST, isDecidable } from "@/lib/my-approvals";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { RequestError, type Actor } from "./service";

const clean = (text: string) => text.trim().slice(0, 4000);

/** Ask the requester a question about a pending approval; one open question at a time. */
export async function askForInfo(approvalId: string, question: string, actor: Actor & { id: string }) {
  const q = clean(question);
  if (!q) throw new RequestError("Write the question for the requester.", { comment: ["Write the question for the requester."] });
  await db.$transaction(async (tx) => {
    const approval = await tx.approval.findUniqueOrThrow({
      where: { id: approvalId },
      include: { stage: { include: { request: { select: { id: true, isDeleted: true, status: { select: { statusType: true } } } } } } },
    });
    const acting = await actingForApproval(tx, approval, actor.id);
    if (!acting) throw new RequestError("This approval is assigned to someone else.");
    if (approval.status !== "PENDING" || !approval.stage.isActive) throw new RequestError("This approval is no longer waiting for you.");
    if (!isDecidable(approval.stage.request)) throw new RequestError("This request is no longer waiting for approval.");
    const claimed = await tx.approval.updateMany({
      where: { id: approvalId, status: "PENDING", stage: { isActive: true, request: DECIDABLE_REQUEST }, OR: [{ infoRequestedAt: null }, { infoAnsweredAt: { not: null } }] },
      data: { infoQuestion: q, infoRequestedAt: new Date(), infoRequestedById: actor.id, infoAnswer: null, infoAnsweredAt: null },
    });
    if (claimed.count !== 1) throw new RequestError("You already asked; the requester has not answered yet.");
    const requestId = approval.stage.requestId;
    await recordHistory(tx, requestId, actor, "approval.info_requested", { reason: q, stage: approval.stage.stage, ...(acting.onBehalfOf ? { onBehalfOf: acting.onBehalfOf } : {}) });
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    if (full.requesterId !== actor.id) {
      await notifyRequest(tx, "request.approval.need_info.requester", full, [full.requester.email], await getSetting("requests", tx), { "actor.name": actor.name, "approval.question": q });
    }
  });
}

/** Questions waiting for this request's requester, on approvals that can still be decided. */
export function openInfoQuestions(requestId: string) {
  return db.approval.findMany({
    where: { status: "PENDING", infoRequestedAt: { not: null }, infoAnsweredAt: null, stage: { requestId, isActive: true, request: DECIDABLE_REQUEST } },
    orderBy: { infoRequestedAt: "asc" },
    select: { id: true, infoQuestion: true, infoRequestedAt: true, approver: { select: { name: true } }, infoRequestedBy: { select: { name: true } } },
  });
}

/** The requester answers; whoever asked (and the approver, if someone asked for them) hears. */
export async function answerInfo(approvalId: string, answer: string, actor: Actor & { id: string }, requestId?: string) {
  const a = clean(answer);
  if (!a) throw new RequestError("Write your answer.", { answer: ["Write your answer."] });
  await db.$transaction(async (tx) => {
    const approval = await tx.approval.findUnique({
      where: { id: approvalId },
      select: { infoQuestion: true, approver: { select: { email: true, isActive: true } }, infoRequestedBy: { select: { email: true, isActive: true } }, stage: { select: { requestId: true, request: { select: { requesterId: true } } } } },
    });
    if (!approval || approval.stage.request.requesterId !== actor.id || (requestId && approval.stage.requestId !== requestId)) throw new RequestError("Only the requester can answer this question.");
    const claimed = await tx.approval.updateMany({
      where: { id: approvalId, status: "PENDING", infoRequestedAt: { not: null }, infoAnsweredAt: null, stage: { isActive: true, request: DECIDABLE_REQUEST } },
      data: { infoAnswer: a, infoAnsweredAt: new Date() },
    });
    if (claimed.count !== 1) throw new RequestError("This question no longer needs an answer.");
    await recordHistory(tx, approval.stage.requestId, actor, "approval.info_answered", { reason: a });
    const full = await tx.request.findUniqueOrThrow({ where: { id: approval.stage.requestId }, include: NOTIFY_INCLUDE });
    const to = [approval.infoRequestedBy, approval.approver].filter((u) => u?.isActive).map((u) => u!.email);
    await notifyRequest(tx, "approval.info_answered.approver", full, to, await getSetting("requests", tx), { "actor.name": actor.name, "approval.question": approval.infoQuestion ?? "", "approval.answer": a });
  });
}
