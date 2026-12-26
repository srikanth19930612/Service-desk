// Phase 443: an administrator gives everything waiting on the approval of someone who has left to
// another person, from "Still with this person" on their page. The approver could always delegate
// (Phases 257-263), but nobody could do it for them once they were gone, so their approvals waited
// for ever. This moves the approvals for good: a delegation ends, and counts for nothing when
// delegation is turned off.
//
// Moved: request, problem, change and release approvals (those of later stages too, or the next
// stage would stop on the same person), CAB votes, and purchase order steps that name them.
// Approvals others had delegated to them go back to those approvers. Stage sign-offs follow the
// role on the record, so they are changed there.
//
// Only for a person who is switched off or cannot sign in, and never to the administrator doing
// it: nobody gives themself someone else's decision.
import type { Prisma } from "@/generated/prisma/client";
import { levelApprovalMail } from "@/lib/approval-mail";
import { audit } from "@/lib/audit";
import { changeLink } from "@/lib/changes/approvals";
import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/mail/outbox";
import { pendingCabVoteWhere } from "@/lib/my-approvals";
import { problemLink } from "@/lib/problems/approvals";
import { movePurchaseSteps, purchaseStepsNaming } from "@/lib/purchases/service";
import { releaseLink } from "@/lib/releases/approvals";
import { recordHistory } from "@/lib/requests/history";
import { NOTIFY_INCLUDE, notifyRequest } from "@/lib/requests/notify";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { recordWork } from "@/lib/work/items";

type Tx = Prisma.TransactionClient;
type Mover = { id: string; name: string };
type Target = { id: string; name: string; email: string; userType: string };
type LevelKind = "problem" | "change" | "release";

export class MoveApprovalsError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** What happened: approvals now with the new person, those given back to their own approver, and those left, with why. */
export type MoveResult = { to: string; moved: number; returned: number; left: { name: string; why: string }[] };

const CANNOT_ACT = { OR: [{ isActive: false }, { loginEnabled: false }] } satisfies Prisma.UserWhereInput;

/** Theirs (and not in the hands of a delegate who can act), or delegated to them by someone else. */
const withPerson = (id: string) => ({ status: "PENDING" as const, OR: [{ approverId: id, delegatedToId: null }, { approverId: id, delegatedTo: CANNOT_ACT }, { delegatedToId: id }] });

/** Waiting stages of a request: the one asked now, and the later ones of an approval still running. */
const requestRows = (id: string): Prisma.ApprovalWhereInput => ({
  ...withPerson(id),
  stage: { status: "PENDING", request: { isDeleted: false }, OR: [{ isActive: true }, { request: { approvalStatus: "PENDING" } }] },
});
const problemRows = (id: string): Prisma.ProblemApprovalWhereInput => ({
  ...withPerson(id),
  level: { status: "PENDING", problem: { isDeleted: false }, OR: [{ isActive: true }, { problem: { status: { notIn: ["RESOLVED", "CLOSED", "CANCELLED"] } } }] },
});
const changeRows = (id: string): Prisma.ChangeApprovalWhereInput => ({
  ...withPerson(id),
  level: { status: "PENDING", change: { isDeleted: false }, OR: [{ isActive: true }, { change: { completedAt: null } }] },
});
const releaseRows = (id: string): Prisma.ReleaseApprovalWhereInput => ({
  ...withPerson(id),
  level: { status: "PENDING", release: { isDeleted: false }, OR: [{ isActive: true }, { release: { completedAt: null } }] },
});

/** How many approvals, votes and purchase steps the form on their page would move. */
export async function movableApprovals(userId: string): Promise<number> {
  const [requests, problems, changes, releases, votes, steps] = await Promise.all([
    db.approval.count({ where: requestRows(userId) }),
    db.problemApproval.count({ where: problemRows(userId) }),
    db.changeApproval.count({ where: changeRows(userId) }),
    db.releaseApproval.count({ where: releaseRows(userId) }),
    db.cabVote.count({ where: pendingCabVoteWhere([userId]) }),
    purchaseStepsNaming(db, userId),
  ]);
  return requests + problems + changes + releases + votes + steps.length;
}

/**
 * Gives what waits on `fromId`'s approval to the person with this email address. Each record is its
 * own transaction and is claimed only while still waiting on them, so a stop halfway leaves
 * nothing half done and the form can be sent again.
 */
export async function moveApprovals(fromId: string, email: string, actor: Mover): Promise<MoveResult> {
  const from = await db.user.findUnique({ where: { id: fromId }, select: { id: true, name: true, isActive: true, loginEnabled: true } });
  if (!from) throw new MoveApprovalsError("This person no longer exists.");
  if (from.isActive && from.loginEnabled) throw new MoveApprovalsError("This person can still sign in and decide. Switch them off first, or ask them to delegate their approvals in My account.");
  const refuse = (text: string) => new MoveApprovalsError(text, { approverEmail: [text] });
  if (!email.trim()) throw refuse("Enter the new approver's email address.");
  const to = await db.user.findFirst({
    where: { email: { equals: email.trim(), mode: "insensitive" }, isActive: true, loginEnabled: true, anonymizedAt: null },
    select: { id: true, name: true, email: true, userType: true },
  });
  if (!to) throw refuse("No active person who can sign in has that email address.");
  if (to.id === actor.id) throw refuse("Choose someone else: you cannot give these approvals to yourself.");

  const result: MoveResult = { to: to.name, moved: 0, returned: 0, left: [] };
  const count = (r: "moved" | "returned" | "gone" | { name: string; why: string }) => {
    if (r === "moved" || r === "returned") result[r] += 1;
    else if (r !== "gone") result.left.push(r);
  };
  for (const { id } of await db.approval.findMany({ where: requestRows(from.id), orderBy: { createdAt: "asc" }, select: { id: true } })) {
    count(await db.$transaction((tx) => moveRequestApproval(tx, id, from, to, actor)));
  }
  const levels: [LevelKind, { id: string }[]][] = [
    ["problem", await db.problemApproval.findMany({ where: problemRows(from.id), orderBy: { createdAt: "asc" }, select: { id: true } })],
    ["change", await db.changeApproval.findMany({ where: changeRows(from.id), orderBy: { createdAt: "asc" }, select: { id: true } })],
    ["release", await db.releaseApproval.findMany({ where: releaseRows(from.id), orderBy: { createdAt: "asc" }, select: { id: true } })],
  ];
  for (const [kind, rows] of levels) for (const { id } of rows) count(await db.$transaction((tx) => moveLevelApproval(tx, kind, id, from, to, actor)));
  for (const { id } of await db.cabVote.findMany({ where: pendingCabVoteWhere([from.id]), select: { id: true } })) {
    count(await db.$transaction((tx) => moveCabVote(tx, id, from, to, actor)));
  }
  for (const r of await movePurchaseSteps(from, to, actor)) count(r);

  await audit({ actorId: actor.id, action: "update", entityType: "User", entityId: from.id, changes: { approvalsMoved: { to: to.name, toId: to.id, moved: result.moved, returned: result.returned, left: result.left.length } } });
  return result;
}

const FREE = { delegatedToId: null, delegatedAt: null };
const technicianOnly = "only technicians approve these";
const alreadyAsked = (to: Target) => `${to.name} is asked for this approval already`;

async function moveRequestApproval(tx: Tx, id: string, from: Mover, to: Target, actor: Mover) {
  const a = await tx.approval.findFirst({ where: { id, ...requestRows(from.id) }, include: { approver: { select: { email: true, isActive: true } }, stage: { select: { id: true, stage: true, isActive: true, requestId: true } } } });
  if (!a) return "gone" as const;
  const request = await tx.request.findUniqueOrThrow({ where: { id: a.stage.requestId }, include: NOTIFY_INCLUDE });
  const settings = await getSetting("requests", tx);
  const live = a.stage.isActive && request.status.statusType !== "COMPLETED";
  const by = { id: actor.id, name: actor.name, type: "user" as const };
  const ask = async (mail: string) => {
    if (live) await notifyRequest(tx, "approval.requested.approver", request, [mail], settings, { "actor.name": actor.name });
  };
  if (a.approverId !== from.id) {
    // Someone else's approval, delegated to the person who left: it goes back to its own approver.
    if (!(await tx.approval.updateMany({ where: { id, status: "PENDING", delegatedToId: from.id }, data: FREE })).count) return "gone" as const;
    await recordHistory(tx, request.id, by, "approval.delegation_taken_back", { stage: a.stage.stage, reason: `Taken back from ${from.name}` });
    if (a.approver.isActive) await ask(a.approver.email);
    return "returned" as const;
  }
  const name = formatRef(request, settings);
  if (request.requesterId === to.id) return { name, why: `${to.name} raised it` };
  if (await tx.approval.count({ where: { stageId: a.stage.id, approverId: to.id } })) return { name, why: alreadyAsked(to) };
  const claimed = await tx.approval.updateMany({ where: { id, status: "PENDING", approverId: from.id }, data: { approverId: to.id, ...FREE, remindedAt: null, reminderCount: 0 } });
  if (!claimed.count) return "gone" as const;
  await recordHistory(tx, request.id, by, "approval.moved", { stage: a.stage.stage, reason: `Moved from ${from.name} to ${to.name}` });
  await ask(to.email);
  return "moved" as const;
}

/** One level approval as the move needs it, whatever its module; null when it no longer waits on the person. */
async function loadLevel(tx: Tx, kind: LevelKind, id: string, fromId: string) {
  const approver = { select: { email: true, isActive: true } } as const;
  if (kind === "problem") {
    const a = await tx.problemApproval.findFirst({ where: { id, ...problemRows(fromId) }, include: { approver, level: { include: { problem: { select: { status: true } } } } } });
    return a && { ...a, recordId: a.level.problemId, level: a.level.name, live: a.level.isActive && !["RESOLVED", "CLOSED", "CANCELLED"].includes(a.level.problem.status) };
  }
  if (kind === "change") {
    const a = await tx.changeApproval.findFirst({ where: { id, ...changeRows(fromId) }, include: { approver, level: { include: { change: { select: { completedAt: true, stage: true } } } } } });
    return a && { ...a, recordId: a.level.changeId, level: a.level.name, live: a.level.isActive && !a.level.change.completedAt && a.level.change.stage === a.level.stage };
  }
  const a = await tx.releaseApproval.findFirst({ where: { id, ...releaseRows(fromId) }, include: { approver, level: { include: { release: { select: { completedAt: true, stage: true } } } } } });
  return a && { ...a, recordId: a.level.releaseId, level: a.level.name, live: a.level.isActive && !a.level.release.completedAt && a.level.release.stage === a.level.stage };
}

const HISTORY = { problem: "approval.", change: "change.approval_", release: "release.approval_" } as const;
const ENTITY = { problem: "Problem", change: "Change", release: "Release" } as const;
const linkOf = (tx: Tx, kind: LevelKind, id: string) => (kind === "problem" ? problemLink(tx, id) : kind === "change" ? changeLink(tx, id) : releaseLink(tx, id));

/** The mail that asks for the decision, with its Approve and Reject buttons. */
async function askFor(tx: Tx, kind: LevelKind, recordId: string, link: { number: number; ref: string; title: string; url: string }, to: string, subject: string, lead: string) {
  const mail = levelApprovalMail({ kind, number: link.number, ref: link.ref, recordUrl: link.url, subject: `${subject}: ${link.ref} ${link.title}`.slice(0, 250), lead });
  await enqueueEmail({ to: [to], ...mail, entityType: ENTITY[kind], entityId: recordId }, tx);
}

async function moveLevelApproval(tx: Tx, kind: LevelKind, id: string, from: Mover, to: Target, actor: Mover) {
  const a = await loadLevel(tx, kind, id, from.id);
  if (!a) return "gone" as const;
  // The three tables have the same columns; only the table differs.
  const table = (kind === "problem" ? tx.problemApproval : kind === "change" ? tx.changeApproval : tx.releaseApproval) as unknown as {
    updateMany(args: { where: object; data: object }): Promise<{ count: number }>;
    count(args: { where: object }): Promise<number>;
  };
  const link = await linkOf(tx, kind, a.recordId);
  const what = `${link.ref} "${link.title}" (${a.level})`;
  const note = (action: string, detail: string) => recordWork(tx, { kind, id: a.recordId }, { id: actor.id, type: "user", name: actor.name }, `${HISTORY[kind]}${action}`, { detail: `${a.level} · ${detail}` });
  if (a.approverId !== from.id) {
    if (!(await table.updateMany({ where: { id, status: "PENDING", delegatedToId: from.id }, data: FREE })).count) return "gone" as const;
    await note("delegation_taken_back", `Taken back from ${from.name}`);
    if (a.live && a.approver.isActive) await askFor(tx, kind, a.recordId, link, a.approver.email, "Approval back with you", `${from.name} can no longer decide ${what} for you. It waits for your decision.`);
    return "returned" as const;
  }
  if (to.userType !== "TECHNICIAN") return { name: link.ref, why: technicianOnly };
  if (await table.count({ where: { levelId: a.levelId, approverId: to.id } })) return { name: link.ref, why: alreadyAsked(to) };
  if (!(await table.updateMany({ where: { id, status: "PENDING", approverId: from.id }, data: { approverId: to.id, ...FREE } })).count) return "gone" as const;
  await note("moved", `Moved from ${from.name} to ${to.name}`);
  if (a.live) await askFor(tx, kind, a.recordId, link, to.email, "Approval needed", `${actor.name} asks you to decide ${what} in place of ${from.name}.`);
  return "moved" as const;
}

async function moveCabVote(tx: Tx, id: string, from: Mover, to: Target, actor: Mover) {
  const vote = await tx.cabVote.findFirst({ where: { AND: [{ id }, pendingCabVoteWhere([from.id])] }, select: { roundId: true, round: { select: { changeId: true } } } });
  if (!vote) return "gone" as const;
  const changeId = vote.round.changeId;
  const link = await changeLink(tx, changeId);
  if (to.userType !== "TECHNICIAN") return { name: `${link.ref} (CAB vote)`, why: technicianOnly };
  if (await tx.cabVote.count({ where: { roundId: vote.roundId, approverId: to.id } })) return { name: `${link.ref} (CAB vote)`, why: `${to.name} has a vote of their own` };
  if (!(await tx.cabVote.updateMany({ where: { id, decision: "PENDING", approverId: from.id }, data: { approverId: to.id } })).count) return "gone" as const;
  await recordWork(tx, { kind: "change", id: changeId }, { id: actor.id, type: "user", name: actor.name }, "change.cab_vote_moved", { detail: `Moved from ${from.name} to ${to.name}` });
  await askFor(tx, "change", changeId, link, to.email, "CAB vote needed", `${actor.name} asks you to vote on ${link.ref} "${link.title}" in place of ${from.name}.`);
  return "moved" as const;
}