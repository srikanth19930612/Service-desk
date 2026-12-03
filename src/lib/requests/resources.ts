// A service request's resources: the answers to its template's questions. Technicians who
// may edit the request can change them; with the approval setting "Restart approval after a
// resource update" on, changed answers on a request that went for its template's approvals
// replace those approval stages and ask again, since the approvers decided on other details
// (the earlier decisions stay in the request's history).
import { db } from "@/lib/db";
import { collidingLines, collisionMessage, type SeenOptions } from "@/lib/edit-collisions";
import { getSetting } from "@/lib/settings";
import { answerField, parseApprovalConfig, readAnswers, parseQuestions, withUnaskedAnswers, type Answer } from "./catalog";
import { recordHistory } from "./history";
import { RequestError, startTemplateApprovals, type Actor } from "./service";

/**
 * Saves new answers; returns whether approval restarted. Phase 328: with the page's mark
 * (`seen.unseenSince`), a save that would change an answer someone changed after the page was
 * drawn (the requester in the portal, or another technician here) is refused, naming the change,
 * until the person saves anyway, as on the edit pages.
 */
export async function updateResources(requestId: string, form: FormData, actor: Actor, seen: SeenOptions = {}) {
  return db.$transaction(async (tx) => {
    // Checked: the row is locked first, so of two saves at once the second reads the first's answers and history.
    if (seen.unseenSince) await tx.$queryRaw`SELECT id FROM "Request" WHERE id = ${requestId} FOR UPDATE`;
    const r = await tx.request.findUniqueOrThrow({
      where: { id: requestId },
      select: { kind: true, answers: true, isDeleted: true, archivedAt: true, status: { select: { statusType: true } }, template: { select: { questions: true, approvalConfig: true } }, _count: { select: { approvalStages: true } } },
    });
    if (r.isDeleted || r.archivedAt || r.status.statusType === "COMPLETED") throw new RequestError("This request can no longer be changed.");
    const questions = parseQuestions(r.template?.questions);
    if (r.kind !== "SERVICE_REQUEST" || !questions.length) throw new RequestError("This request has no resources to change.");
    const { answers: given, errors } = readAnswers(questions, form);
    if (Object.keys(errors).length) throw new RequestError("Check the highlighted fields.", errors);
    // Phase 281: answers to questions no longer on the template were not on the form; they stay.
    const answers = withUnaskedAnswers(r.answers, given, questions);

    const before = new Map((Array.isArray(r.answers) ? (r.answers as Answer[]) : []).map((a) => [a.id, a.value]));
    const after = new Map(answers.map((a) => [a.id, a.value]));
    const changed = questions.filter((q) => (before.get(q.id) ?? "") !== (after.get(q.id) ?? ""));
    if (!changed.length) return { changed: 0, restarted: false };
    const changes = changed.map((q) => ({ field: answerField(q.id), label: q.label, from: before.get(q.id) ?? null, to: after.get(q.id) ?? null }));
    if (seen.unseenSince) {
      const lines = await collidingLines(tx, "Request", requestId, seen.unseenSince, changes, seen.zone);
      if (lines) throw new RequestError(collisionMessage("request"), { overwrite: lines });
    }
    await tx.request.update({ where: { id: requestId }, data: { answers, lastActivityAt: new Date() } });
    await recordHistory(tx, requestId, actor, "request.resources_updated", { changes });

    // Approval asked of the template's approvers before: ask again on the new details.
    // Only the template's own approvals restart: approvals asked by hand stay as they are.
    const templateApprovals = parseApprovalConfig(r.template?.approvalConfig).length > 0;
    const restart = (await getSetting("approvals", tx)).restartOnResourceUpdate && templateApprovals && r._count.approvalStages > 0;
    if (!restart) return { changed: changed.length, restarted: false };
    await tx.approvalStage.deleteMany({ where: { requestId } });
    await tx.request.update({ where: { id: requestId }, data: { approvalStatus: "NOT_CONFIGURED" } });
    await recordHistory(tx, requestId, actor, "approval.restarted", { reason: "Resources updated" });
    await startTemplateApprovals(tx, requestId);
    return { changed: changed.length, restarted: true };
  });
}
