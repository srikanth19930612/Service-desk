// Cancel flags: when requesters may only ask to cancel (Setup > Self-service portal >
// Cancelling: "ask the technician"), asking raises a flag on the request instead of
// cancelling it. The technician accepts (the request is canceled) or rejects it with a
// reason. The flag goes whenever the request is completed by any route (see updateRequest).
//
// Callers check the person's rights: the requester raises the flag on their own request;
// accepting needs the right to close requests, rejecting the right to edit them.
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { NOTIFY_INCLUDE, notifyRequest, pickedTechnicianEmails } from "./notify";
import { groupAddresses, RequestError, updateRequest, type Actor } from "./service";

const reasonOf = (reason: string) => reason.trim().slice(0, 2000);

/** The requester asks to cancel. One flag at a time, and only on requests still open. */
export async function raiseCancelFlag(requestId: string, reason: string, actor: Actor & { id: string }) {
  await db.$transaction(async (tx) => {
    const claimed = await tx.request.updateMany({
      where: { id: requestId, cancelRequestedAt: null, isDeleted: false, status: { statusType: { not: "COMPLETED" } } },
      data: { cancelRequestedAt: new Date(), cancelRequestedById: actor.id, cancelRequestReason: reasonOf(reason) || null },
    });
    if (claimed.count !== 1) throw new RequestError("This request cannot be canceled now, or you have already asked.");
    await recordHistory(tx, requestId, actor, "request.cancel_flag_raised", { reason: reasonOf(reason) || "No reason given" });
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    // The request's technician (else its group) and the technicians picked on the rule.
    const own = full.technician ? [full.technician.email] : full.groupId ? await groupAddresses(tx, full.groupId) : [];
    await notifyRequest(tx, "request.cancel_flag.technicians", full, [...own, ...(await pickedTechnicianEmails(tx, "request.cancel_flag.technicians", actor.id))], await getSetting("requests", tx), {
      "actor.name": actor.name,
      "cancel.reason": reasonOf(reason) || "None given",
    });
  });
}

/** Accept: the request is canceled through the usual status change (life cycle and mails). */
export async function acceptCancelFlag(requestId: string, actor: Actor) {
  const r = await db.request.findUnique({ where: { id: requestId }, select: { cancelRequestedAt: true, cancelRequestReason: true, status: { select: { statusType: true } } } });
  if (!r?.cancelRequestedAt) throw new RequestError("Nobody has asked to cancel this request.");
  if (r.status.statusType === "COMPLETED") {
    // Should not happen (completing clears the flag), but never cancel a finished request.
    await db.request.updateMany({ where: { id: requestId }, data: { cancelRequestedAt: null, cancelRequestedById: null, cancelRequestReason: null } });
    throw new RequestError("This request is already completed.");
  }
  const canceled = await db.status.findUniqueOrThrow({ where: { systemKey: "canceled" } });
  await updateRequest(requestId, { statusId: canceled.id, closureComments: `Canceled at the requester's request.${r.cancelRequestReason ? ` Reason: ${r.cancelRequestReason}` : ""}` }, actor, {
    reason: "Cancel flag accepted",
  });
}

/** Reject: the flag goes, the request stays as it was, and the requester may hear why. */
export async function rejectCancelFlag(requestId: string, reason: string, actor: Actor) {
  if (!reasonOf(reason)) throw new RequestError("Say why it stays open.", { reason: ["Say why it stays open."] });
  await db.$transaction(async (tx) => {
    const cleared = await tx.request.updateMany({ where: { id: requestId, cancelRequestedAt: { not: null }, status: { statusType: { not: "COMPLETED" } } }, data: { cancelRequestedAt: null, cancelRequestedById: null, cancelRequestReason: null } });
    if (cleared.count !== 1) throw new RequestError("Nobody has asked to cancel this request.");
    await recordHistory(tx, requestId, actor, "request.cancel_flag_rejected", { reason: reasonOf(reason) });
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    await notifyRequest(tx, "request.cancel_rejected.requester", full, [full.requester.email], await getSetting("requests", tx), { "actor.name": actor.name, "cancel.reason": reasonOf(reason) });
  });
}
