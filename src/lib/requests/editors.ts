// Request editors: when a template has the Editor field, the requester names someone (not a
// technician) to fill in more details. The request waits On Hold until that person updates
// it once from the portal; then it opens, and the template's approvals start. Technicians may
// hand the update to someone else while it waits.
//
// The editor may read the request in the portal (see portalVisibleWhere); replying, closing
// and cancelling stay with the requester.
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { RequestError, startTemplateApprovals, updateRequest, type Actor } from "./service";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

/** Someone who may be a request's editor: active, not a technician, not the requester. */
async function checkEditor(tx: Tx, editorId: string, requesterId: string) {
  const u = await tx.user.findUnique({ where: { id: editorId }, select: { id: true, name: true, email: true, isActive: true, userType: true } });
  if (!u?.isActive || u.userType === "TECHNICIAN" || u.id === requesterId) throw new RequestError("Choose someone else to fill in the details.", { editorId: ["Choose someone else to fill in the details."] });
  return u;
}

/** The editor's one update: their details go in, the request opens, approvals start. */
export async function editorUpdate(requestId: string, input: { subject: string; description: string | null; customFields?: Record<string, unknown> }, actor: Actor & { id: string }) {
  const subject = input.subject.trim();
  if (!subject) throw new RequestError("Enter a subject.", { subject: ["Enter a subject."] });
  await db.$transaction(async (tx) => {
    // Claimed, so the update happens once, and only by the editor, while the request waits.
    const claimed = await tx.request.updateMany({
      where: { id: requestId, editorId: actor.id, editorWaitingSince: { not: null }, isDeleted: false, status: { statusType: { not: "COMPLETED" } } },
      data: { editorWaitingSince: null, editorUpdatedAt: new Date() },
    });
    if (claimed.count !== 1) throw new RequestError("This request no longer waits for your update.");
    const open = await tx.status.findUniqueOrThrow({ where: { systemKey: "open" } });
    await updateRequest(requestId, { subject, description: input.description, statusId: open.id, ...(input.customFields ? { customFields: input.customFields } : {}) }, actor, {
      tx,
      audience: "portal",
      freeMove: true,
      reason: "Updated by the editor",
      quietStatus: true,
    });
    await recordHistory(tx, requestId, actor, "request.editor_updated");
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    const settings = await getSetting("requests", tx);
    const who = { "actor.name": actor.name, "editor.name": actor.name };
    await notifyRequest(tx, "request.editor.updated.requester", full, [full.requester.email], settings, who);
    if (full.technician) await notifyRequest(tx, "request.editor.updated.technician", full, [full.technician.email], settings, who);
    // Approvals waited for the editor's details (the reference asks approvers only now).
    await startTemplateApprovals(tx, requestId);
  });
}

/** A technician hands the update to someone else while the request waits for it. */
export async function changeEditor(requestId: string, editorId: string, actor: Actor) {
  await db.$transaction(async (tx) => {
    const r = await tx.request.findUnique({ where: { id: requestId }, select: { requesterId: true, editorId: true, editorWaitingSince: true, editor: { select: { name: true, email: true, isActive: true } } } });
    if (!r?.editorWaitingSince) throw new RequestError("This request does not wait for an editor.");
    if (r.editorId === editorId) return;
    const next = await checkEditor(tx, editorId, r.requesterId);
    const claimed = await tx.request.updateMany({ where: { id: requestId, editorId: r.editorId, editorWaitingSince: { not: null } }, data: { editorId: next.id, editorWaitingSince: new Date() } });
    if (claimed.count !== 1) throw new RequestError("This request has changed. Reload and try again.");
    await recordHistory(tx, requestId, actor, "request.editor_changed", { reason: `${r.editor?.name ?? "Nobody"} → ${next.name}` });
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    const settings = await getSetting("requests", tx);
    if (r.editor?.isActive) await notifyRequest(tx, "request.editor.removed.editor", full, [r.editor.email], settings, { "actor.name": actor.name, "editor.name": r.editor.name });
    await notifyRequest(tx, "request.editor.waiting.editor", full, [next.email], settings, { "actor.name": actor.name, "editor.name": next.name });
  });
}

