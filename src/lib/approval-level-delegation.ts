// Phase 262: the reference's ad-hoc delegation of one approval (Phase 261 built it for request
// approvals) for the approval levels of problems, changes and releases. The approver hands one
// pending approval to someone else, who decides it on their behalf (actingForApproval) and finds
// it in My approvals. The same rules as for requests: only while the Delegation settings allow
// ad-hoc delegation; one hop (whoever received it cannot pass it on); the delegate is an active
// technician who can sign in, as approvers of these levels are; the approver can take it back,
// whatever the settings, until it is decided. Each module keeps its own history keys.
//
// Phase 263: the reference also lets change and release managers delegate approvals within their
// modules. Here that is the record's own Change manager or Release manager (managerId: the reference's
// SDChangeManager / SDReleaseManager role is what lets a technician be a change's manager). They may
// delegate someone else's waiting approval on their record that is not delegated already (never
// overriding the approver's own choice, and keeping it one hop), to anyone but themself and the
// approver, and take back any delegation on it. The approver is told both times. Problems have no
// manager, so only their approvers delegate.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { levelApprovalMail } from "@/lib/approval-mail";
import { adHocDelegationOn } from "@/lib/delegation";
import { appUrl, enqueueEmail } from "@/lib/mail/outbox";
import { changeLink } from "@/lib/changes/approvals";
import { ChangeError } from "@/lib/changes/service";
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { isProblemDecidable, problemLink } from "@/lib/problems/approvals";
import { ProblemError } from "@/lib/problems/service";
import { releaseLink } from "@/lib/releases/approvals";
import { ReleaseError } from "@/lib/releases/service";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { recordWork, type WorkActor } from "@/lib/work/items";

type Tx = Prisma.TransactionClient;
export type LevelKind = "problem" | "change" | "release";
type Actor = WorkActor & { id: string; name: string };

const ERROR = { problem: ProblemError, change: ChangeError, release: ReleaseError } as const;
/** The module's own history keys: "approval.delegated" on a problem, "change.approval_delegated" on a change. */
const HISTORY_PREFIX = { problem: "approval.", change: "change.approval_", release: "release.approval_" } as const;
const ENTITY = { problem: "Problem", change: "Change", release: "Release" } as const;
/** Who besides the approver may delegate: the record's manager (Phase 263). */
const MANAGER = { problem: null, change: "change manager", release: "release manager" } as const;
const who = (kind: LevelKind) => (MANAGER[kind] ? `the approver or the ${MANAGER[kind]}` : "the approver");

/** One approval as the checks need it, whatever its module. */
type Loaded = {
  approverId: string;
  approver: { name: string; email: string; isActive: boolean };
  delegatedToId: string | null;
  delegatedToName: string | null;
  /** The record's Change or Release manager; null on problems. */
  managerId: string | null;
  recordId: string;
  level: string;
  live: boolean;
  decided: boolean;
};

async function load(tx: Tx, kind: LevelKind, id: string): Promise<Loaded | null> {
  const people = { delegatedTo: { select: { name: true } }, approver: { select: { name: true, email: true, isActive: true } } } as const;
  if (kind === "problem") {
    const a = await tx.problemApproval.findUnique({ where: { id }, include: { ...people, level: { include: { problem: { select: { isDeleted: true, status: true } } } } } });
    if (!a) return null;
    const live = a.status === "PENDING" && a.level.status === "PENDING" && a.level.isActive && isProblemDecidable(a.level.problem);
    return { approverId: a.approverId, approver: a.approver, delegatedToId: a.delegatedToId, delegatedToName: a.delegatedTo?.name ?? null, managerId: null, recordId: a.level.problemId, level: a.level.name, live, decided: a.status !== "PENDING" };
  }
  if (kind === "change") {
    const a = await tx.changeApproval.findUnique({ where: { id }, include: { ...people, level: { include: { change: { select: { isDeleted: true, completedAt: true, stage: true, managerId: true } } } } } });
    if (!a) return null;
    const c = a.level.change;
    const live = a.status === "PENDING" && a.level.status === "PENDING" && a.level.isActive && !c.isDeleted && !c.completedAt && c.stage === a.level.stage;
    const level = `${CHANGE_STAGE_LABEL[a.level.stage] ?? a.level.stage}: ${a.level.name}`;
    return { approverId: a.approverId, approver: a.approver, delegatedToId: a.delegatedToId, delegatedToName: a.delegatedTo?.name ?? null, managerId: c.managerId, recordId: a.level.changeId, level, live, decided: a.status !== "PENDING" };
  }
  const a = await tx.releaseApproval.findUnique({ where: { id }, include: { ...people, level: { include: { release: { select: { isDeleted: true, completedAt: true, stage: true, managerId: true } } } } } });
  if (!a) return null;
  const r = a.level.release;
  const live = a.status === "PENDING" && a.level.status === "PENDING" && a.level.isActive && !r.isDeleted && !r.completedAt && r.stage === a.level.stage;
  const level = `${RELEASE_STAGE_LABEL[a.level.stage] ?? a.level.stage}: ${a.level.name}`;
  return { approverId: a.approverId, approver: a.approver, delegatedToId: a.delegatedToId, delegatedToName: a.delegatedTo?.name ?? null, managerId: r.managerId, recordId: a.level.releaseId, level, live, decided: a.status !== "PENDING" };
}

/** Whether `actorId` acts as the approval's manager here (not its approver). */
const asManager = (a: Loaded, actorId: string) => a.approverId !== actorId && Boolean(a.managerId) && a.managerId === actorId;

/** Sets (or clears) the delegate; with `onlyIfFree`, only while nobody holds it (a claim: returns 0 when lost). */
async function setDelegate(tx: Tx, kind: LevelKind, id: string, delegateId: string | null, onlyIfFree = false) {
  const where = onlyIfFree ? { id, delegatedToId: null } : { id };
  const data = { delegatedToId: delegateId, delegatedAt: delegateId ? new Date() : null };
  const r =
    kind === "problem"
      ? await tx.problemApproval.updateMany({ where, data })
      : kind === "change"
        ? await tx.changeApproval.updateMany({ where, data })
        : await tx.releaseApproval.updateMany({ where, data });
  return r.count;
}

const record = (tx: Tx, kind: LevelKind, recordId: string, actor: Actor, what: "delegated" | "delegation_taken_back", detail: string) =>
  recordWork(tx, { kind, id: recordId }, { id: actor.id, type: actor.type, name: actor.name }, `${HISTORY_PREFIX[kind]}${what}`, { detail });

const linkOf = (tx: Tx, kind: LevelKind, recordId: string) => (kind === "problem" ? problemLink(tx, recordId) : kind === "change" ? changeLink(tx, recordId) : releaseLink(tx, recordId));

async function mail(tx: Tx, kind: LevelKind, recordId: string, to: string, subject: string, text: string) {
  await enqueueEmail({ to: [to], subject: subject.slice(0, 250), text: `${text}\n\n${appUrl()}/approvals`, entityType: ENTITY[kind], entityId: recordId }, tx);
}

/** Phase 348: a mail asking `to` to decide the approval, with Approve and Reject buttons. */
async function decisionMail(tx: Tx, kind: LevelKind, link: { number: number; ref: string; url: string }, recordId: string, to: string, subject: string, lead: string) {
  const m = levelApprovalMail({ kind, number: link.number, ref: link.ref, recordUrl: link.url, subject: subject.slice(0, 250), lead });
  await enqueueEmail({ to: [to], ...m, entityType: ENTITY[kind], entityId: recordId }, tx);
}

/**
 * Delegates one pending approval to `delegateId`: by its approver (or to someone else again), or
 * (Phase 263) by the record's manager when it is not delegated yet. The delegate is told by email,
 * and the approver too when the manager did it.
 */
export async function delegateLevelApproval(kind: LevelKind, approvalId: string, delegateId: string, actor: Actor) {
  const Err = ERROR[kind];
  if (!(await adHocDelegationOn())) throw new Err("Ad-hoc delegation of approvals is turned off.");
  return db.$transaction(async (tx) => {
    const a = await load(tx, kind, approvalId);
    if (!a) throw new Err("This approval no longer exists.");
    const manager = asManager(a, actor.id);
    if (a.approverId !== actor.id && !manager) throw new Err(`Only ${who(kind)} can delegate this approval.`);
    if (!a.live) throw new Err("This approval is no longer waiting for a decision.");
    if (manager && a.delegatedToId) throw new Err("This approval is delegated already. Take it back first.");
    if (delegateId === actor.id) throw new Err("Choose someone else.", { delegateEmail: ["Choose someone else."] });
    if (delegateId === a.approverId) throw new Err("Choose someone other than the approver.", { delegateEmail: ["Choose someone other than the approver."] });
    const delegate = await tx.user.findFirst({
      where: { id: delegateId, userType: "TECHNICIAN", isActive: true, loginEnabled: true, anonymizedAt: null },
      select: { id: true, name: true, email: true },
    });
    if (!delegate) throw new Err("Choose an active technician who can sign in.", { delegateEmail: ["Choose an active technician who can sign in."] });
    // The manager claims it only while still undelegated, so an approver delegating at the same moment wins.
    if (!(await setDelegate(tx, kind, approvalId, delegate.id, manager))) throw new Err("This approval is delegated already. Take it back first.");
    await record(tx, kind, a.recordId, actor, "delegated", manager ? `${a.level} · ${a.approver.name}'s approval delegated to ${delegate.name}` : `${a.level} · Delegated to ${delegate.name}`);
    const link = await linkOf(tx, kind, a.recordId);
    const what = `${link.ref} "${link.title}" (${a.level})`;
    const by = manager ? `${actor.name}, the ${MANAGER[kind]}, delegated ${a.approver.name}'s approval of` : `${actor.name} delegated their approval of`;
    await decisionMail(tx, kind, link, a.recordId, delegate.email, `Approval needed: ${link.ref} ${link.title}`, `${by} ${what} to you. Decide it on their behalf in My approvals.`);
    if (manager && a.approver.isActive) {
      await mail(tx, kind, a.recordId, a.approver.email, `Approval delegated: ${link.ref} ${link.title}`, `${actor.name}, the ${MANAGER[kind]}, delegated your approval of ${what} to ${delegate.name}, who may now decide it on your behalf. You can take it back in My approvals.`);
    }
    return delegate;
  });
}

/**
 * The approver, or (Phase 263) the record's manager, takes a delegated approval back; works whatever
 * the Delegation settings say, until it is decided. When the manager does, the approver is told.
 */
export async function takeBackLevelApproval(kind: LevelKind, approvalId: string, actor: Actor) {
  const Err = ERROR[kind];
  await db.$transaction(async (tx) => {
    const a = await load(tx, kind, approvalId);
    const manager = a ? asManager(a, actor.id) : false;
    if (!a || (a.approverId !== actor.id && !manager)) throw new Err(`Only ${who(kind)} can take this approval back.`);
    if (!a.delegatedToId) throw new Err("This approval is not delegated.");
    // Once decided, the delegation is part of the record and stays.
    if (a.decided) throw new Err("This approval has been decided.");
    await setDelegate(tx, kind, approvalId, null);
    const from = a.delegatedToName ?? "the delegate";
    await record(tx, kind, a.recordId, actor, "delegation_taken_back", manager ? `${a.level} · ${a.approver.name}'s approval taken back from ${from}` : `${a.level} · Taken back from ${from}`);
    if (manager && a.approver.isActive) {
      const link = await linkOf(tx, kind, a.recordId);
      await decisionMail(tx, kind, link, a.recordId, a.approver.email, `Approval back with you: ${link.ref} ${link.title}`, `${actor.name}, the ${MANAGER[kind]}, took your approval of ${link.ref} "${link.title}" (${a.level}) back from ${from}. It waits for your decision.`);
    }
  });
}
