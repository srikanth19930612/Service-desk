// Phase 349: decision buttons in the change and release mails that already reach the people a CAB vote
// or a stage sign-off waits on (a status's "email these roles" mail, the mail saying they were given a
// role). No mail is added and nobody else is told: of a mail's readers, only those with a decision
// waiting on that record right now get the buttons, built from the record's kind and number alone. As
// in Phases 343 and 348, a button only opens My approvals with that record first; nothing is recorded
// until the person submits there.
//
// Phase 350: the people a stage's sign-off waits on hear when the record enters that stage, in a mail of
// their own (notifySignOffNeeded) unless another mail of the same move already gave them Sign off.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { approverIdsFor } from "@/lib/delegation";
import { appUrl } from "@/lib/mail/outbox";
import { pendingCabVoteWhere } from "@/lib/my-approvals";
import { notifyEvent } from "@/lib/notify-event";
import { recordButtonsHtml, recordButtonsText, recordFocusUrl, signOffButtonHtml, signOffButtonText } from "@/lib/requests/approval-links";
import { getSetting } from "@/lib/settings";
import { stageSignOff, type StageModuleKey } from "@/lib/stage-roles";

type Tx = Prisma.TransactionClient | typeof db;

/** What waits on a person: their vote in the change's current CAB round, or the sign-off of the record's stage. */
export type WaitingDecision = "vote" | "signoff";

/**
 * Of these people, who has a decision waiting on the record now, as their My approvals lists it: a
 * vote (their own, or one they cover while its voter is away) in the current, undecided round of a
 * change at its CAB stage; else the sign-off of the record's current stage, when a role they hold may
 * give it and nobody has yet. Nothing waits on a record in the trash or closed.
 */
export async function waitingDecisions(tx: Tx, module: StageModuleKey, recordId: string, userIds: string[]): Promise<Map<string, WaitingDecision>> {
  const out = new Map<string, WaitingDecision>();
  if (!userIds.length) return out;
  const record =
    module === "CHANGE"
      ? await tx.change.findUnique({ where: { id: recordId }, select: { isDeleted: true, completedAt: true } })
      : await tx.release.findUnique({ where: { id: recordId }, select: { isDeleted: true, completedAt: true } });
  if (!record || record.isDeleted || record.completedAt) return out;
  if (module === "CHANGE") {
    // Votes of the current round still undecided, each person matched as their approvals page lists
    // votes (pendingCabVoteWhere over approverIdsFor), so a voter whose votes someone covers gets none.
    const undecided = await tx.cabVote.count({ where: { round: { changeId: recordId, isCurrent: true, status: "PENDING" }, decision: "PENDING" } });
    for (const id of undecided ? userIds : []) {
      const ids = await approverIdsFor(tx, id);
      if ((await tx.cabVote.count({ where: { AND: [pendingCabVoteWhere(ids), { round: { changeId: recordId } }] } })) > 0) out.set(id, "vote");
    }
  }
  const signOff = await stageSignOff(module, recordId, null, tx);
  if (signOff?.needed && !signOff.given) for (const id of userIds) if (!out.has(id) && signOff.approverIds.includes(id)) out.set(id, "signoff");
  return out;
}

/** The buttons for one decision: Approve and Reject for a vote, one Sign off for a sign-off; and where the mail's own link goes when it has none. */
export function decisionButtons(kind: "change" | "release", number: number, what: WaitingDecision) {
  return what === "vote"
    ? { text: recordButtonsText(kind, number), html: recordButtonsHtml(kind, number), focusUrl: recordFocusUrl(kind, number) }
    : { text: signOffButtonText(kind, number), html: signOffButtonHtml(kind, number), focusUrl: recordFocusUrl(kind, number) };
}

/**
 * Phase 350: the record has just entered a stage (created, moved on, sent back). When the stage needs a
 * sign-off nobody has given yet, the people who may give it get "Stage sign-off needed" with the Sign off
 * button: never the person who moved it, nobody inactive, and nobody in `asked` (the readers another mail
 * of the same move already gave Sign off). Technicians get the record's link; others My approvals on it.
 * Sign-offs are not delegated (approveStage takes the role holder only), so nobody covering hears of it.
 */
export async function notifySignOffNeeded(
  tx: Tx,
  module: StageModuleKey,
  recordId: string,
  actor: { id: string | null; name: string },
  asked: ReadonlySet<string> = new Set(),
  comment?: string | null,
) {
  const record =
    module === "CHANGE"
      ? await tx.change.findUnique({ where: { id: recordId }, select: { number: true, title: true, isDeleted: true, completedAt: true } })
      : await tx.release.findUnique({ where: { id: recordId }, select: { number: true, title: true, isDeleted: true, completedAt: true } });
  if (!record || record.isDeleted || record.completedAt) return;
  const signOff = await stageSignOff(module, recordId, null, tx);
  if (!signOff?.needed || signOff.given) return;
  const ids = signOff.approverIds.filter((id) => id !== actor.id && !asked.has(id));
  if (!ids.length) return;
  const users = await tx.user.findMany({ where: { id: { in: ids }, isActive: true }, select: { email: true, userType: true } });
  const kind = module === "CHANGE" ? "change" : "release";
  const itsm = await getSetting("itsm", tx);
  const values = {
    [`${kind}.ref`]: `${module === "CHANGE" ? itsm.changePrefix : itsm.releasePrefix}${record.number}`,
    [`${kind}.title`]: record.title,
    [`${kind}.stage`]: signOff.label,
    [`${kind}.comment`]: comment?.trim() ? `Comment: ${comment.trim()}` : "",
    "actor.name": actor.name,
  };
  for (const tech of [true, false]) {
    const to = users.filter((u) => (u.userType === "TECHNICIAN") === tech).map((u) => u.email);
    if (!to.length) continue;
    await notifyEvent(tx, `${kind}.signoff.needed`, values, to, {
      entityType: module === "CHANGE" ? "Change" : "Release",
      entityId: recordId,
      link: tech ? { label: `Open the ${kind}`, url: `${appUrl()}/${kind}s/${record.number}` } : null,
      buttons: decisionButtons(kind, record.number, "signoff"),
    });
  }
}
