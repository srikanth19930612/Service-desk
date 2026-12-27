// Phase 261: the reference's "Enable ad-hoc delegations for approvals": an approver hands one
// pending request approval to someone else, who decides it on their behalf. Only the approver
// delegates (one hop: whoever received it cannot pass it on), and only while the Delegation
// settings allow it; the approver can take it back at any time, whatever the settings.
import { db } from "@/lib/db";
import { mayCover, NOBODY_TO_COVER } from "@/lib/delegation";
import { DECIDABLE_REQUEST } from "@/lib/my-approvals";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { RequestError, type Actor } from "./service";

/** Delegates `approvalId` to `delegateId` ("": an address nobody has, refused like another company's), or to someone else again; told to the delegate. */
export async function delegateApproval(approvalId: string, delegateId: string, actor: Actor & { id: string }) {
  const rules = await getSetting("delegation");
  if (!rules.enabled || !rules.adHoc) throw new RequestError("Ad-hoc delegation of approvals is turned off.");
  return db.$transaction(async (tx) => {
    const approval = await tx.approval.findUnique({ where: { id: approvalId }, include: { stage: { select: { stage: true, requestId: true } } } });
    if (!approval) throw new RequestError("This approval no longer exists.");
    if (approval.approverId !== actor.id) throw new RequestError("Only the approver can delegate this approval.");
    const live = await tx.approval.count({ where: { id: approvalId, status: "PENDING", stage: { isActive: true, request: DECIDABLE_REQUEST } } });
    if (!live) throw new RequestError("This approval is no longer waiting for a decision.");
    if (delegateId === actor.id) throw new RequestError("Choose someone else.", { delegateEmail: ["Choose someone else."] });
    if (!(await mayCover(tx, actor.id, delegateId))) throw new RequestError("Check the highlighted fields.", { delegateEmail: [NOBODY_TO_COVER] });
    const delegate = await tx.user.findFirst({ where: { id: delegateId, isActive: true, loginEnabled: true, anonymizedAt: null }, select: { id: true, name: true, email: true } });
    if (!delegate) throw new RequestError("Choose an active person who can sign in.", { delegateEmail: ["Choose an active person who can sign in."] });
    await tx.approval.update({ where: { id: approvalId }, data: { delegatedToId: delegate.id, delegatedAt: new Date() } });
    const requestId = approval.stage.requestId;
    await recordHistory(tx, requestId, actor, "approval.delegated", { stage: approval.stage.stage, reason: `Delegated to ${delegate.name}` });
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    await notifyRequest(tx, "approval.requested.approver", full, [delegate.email], await getSetting("requests", tx), { "actor.name": actor.name });
    return delegate;
  });
}

/** The approver takes a delegated approval back; works whatever the Delegation settings say. */
export async function takeBackApproval(approvalId: string, actor: Actor & { id: string }) {
  await db.$transaction(async (tx) => {
    const approval = await tx.approval.findUnique({ where: { id: approvalId }, include: { stage: { select: { stage: true, requestId: true } }, delegatedTo: { select: { name: true } } } });
    if (!approval || approval.approverId !== actor.id) throw new RequestError("Only the approver can take this approval back.");
    if (!approval.delegatedToId) throw new RequestError("This approval is not delegated.");
    // Phase 262: once decided, the delegation is part of the record and stays.
    if (approval.status !== "PENDING") throw new RequestError("This approval has been decided.");
    await tx.approval.update({ where: { id: approvalId }, data: { delegatedToId: null, delegatedAt: null } });
    await recordHistory(tx, approval.stage.requestId, actor, "approval.delegation_taken_back", { stage: approval.stage.stage, reason: `Taken back from ${approval.delegatedTo?.name ?? "the delegate"}` });
  });
}
