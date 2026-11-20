// Phase 262: the reference's ad-hoc delegation of one approval (Phase 261 built it for request
// approvals) for the approval levels of problems, changes and releases. The approver hands one
// pending approval to someone else, who decides it on their behalf (actingForApproval) and finds
// it in My approvals. The same rules as for requests: only while the Delegation settings allow
// ad-hoc delegation; only the approver delegates (one hop: whoever received it cannot pass it on);
// the delegate is an active technician who can sign in, as approvers of these levels are; the
// approver can always take it back, whatever the settings. Each module keeps its own history keys.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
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

/** One approval as the checks need it, whatever its module. */
type Loaded = { approverId: string; delegatedToId: string | null; delegatedToName: string | null; recordId: string; level: string; live: boolean; decided: boolean };

async function load(tx: Tx, kind: LevelKind, id: string): Promise<Loaded | null> {
  const delegatedTo = { select: { name: true } } as const;
  if (kind === "problem") {
    const a = await tx.problemApproval.findUnique({ where: { id }, include: { delegatedTo, level: { include: { problem: { select: { isDeleted: true, status: true } } } } } });
    if (!a) return null;
    const live = a.status === "PENDING" && a.level.status === "PENDING" && a.level.isActive && isProblemDecidable(a.level.problem);
    return { approverId: a.approverId, delegatedToId: a.delegatedToId, delegatedToName: a.delegatedTo?.name ?? null, recordId: a.level.problemId, level: a.level.name, live, decided: a.status !== "PENDING" };
  }
  if (kind === "change") {
    const a = await tx.changeApproval.findUnique({ where: { id }, include: { delegatedTo, level: { include: { change: { select: { isDeleted: true, completedAt: true, stage: true } } } } } });
    if (!a) return null;
    const c = a.level.change;
    const live = a.status === "PENDING" && a.level.status === "PENDING" && a.level.isActive && !c.isDeleted && !c.completedAt && c.stage === a.level.stage;
    return { approverId: a.approverId, delegatedToId: a.delegatedToId, delegatedToName: a.delegatedTo?.name ?? null, recordId: a.level.changeId, level: `${CHANGE_STAGE_LABEL[a.level.stage] ?? a.level.stage}: ${a.level.name}`, live, decided: a.status !== "PENDING" };
  }
  const a = await tx.releaseApproval.findUnique({ where: { id }, include: { delegatedTo, level: { include: { release: { select: { isDeleted: true, completedAt: true, stage: true } } } } } });
  if (!a) return null;
  const r = a.level.release;
  const live = a.status === "PENDING" && a.level.status === "PENDING" && a.level.isActive && !r.isDeleted && !r.completedAt && r.stage === a.level.stage;
  return { approverId: a.approverId, delegatedToId: a.delegatedToId, delegatedToName: a.delegatedTo?.name ?? null, recordId: a.level.releaseId, level: `${RELEASE_STAGE_LABEL[a.level.stage] ?? a.level.stage}: ${a.level.name}`, live, decided: a.status !== "PENDING" };
}

async function setDelegate(tx: Tx, kind: LevelKind, id: string, delegateId: string | null) {
  const data = { delegatedToId: delegateId, delegatedAt: delegateId ? new Date() : null };
  if (kind === "problem") await tx.problemApproval.update({ where: { id }, data });
  else if (kind === "change") await tx.changeApproval.update({ where: { id }, data });
  else await tx.releaseApproval.update({ where: { id }, data });
}

const record = (tx: Tx, kind: LevelKind, recordId: string, actor: Actor, what: "delegated" | "delegation_taken_back", detail: string) =>
  recordWork(tx, { kind, id: recordId }, { id: actor.id, type: actor.type, name: actor.name }, `${HISTORY_PREFIX[kind]}${what}`, { detail });

/** Delegates one pending approval to `delegateId` (or to someone else again); the delegate is told by email. */
export async function delegateLevelApproval(kind: LevelKind, approvalId: string, delegateId: string, actor: Actor) {
  const Err = ERROR[kind];
  if (!(await adHocDelegationOn())) throw new Err("Ad-hoc delegation of approvals is turned off.");
  return db.$transaction(async (tx) => {
    const a = await load(tx, kind, approvalId);
    if (!a) throw new Err("This approval no longer exists.");
    if (a.approverId !== actor.id) throw new Err("Only the approver can delegate this approval.");
    if (!a.live) throw new Err("This approval is no longer waiting for a decision.");
    if (delegateId === actor.id) throw new Err("Choose someone else.", { delegateEmail: ["Choose someone else."] });
    const delegate = await tx.user.findFirst({
      where: { id: delegateId, userType: "TECHNICIAN", isActive: true, loginEnabled: true, anonymizedAt: null },
      select: { id: true, name: true, email: true },
    });
    if (!delegate) throw new Err("Choose an active technician who can sign in.", { delegateEmail: ["Choose an active technician who can sign in."] });
    await setDelegate(tx, kind, approvalId, delegate.id);
    await record(tx, kind, a.recordId, actor, "delegated", `${a.level} · Delegated to ${delegate.name}`);
    const link = kind === "problem" ? await problemLink(tx, a.recordId) : kind === "change" ? await changeLink(tx, a.recordId) : await releaseLink(tx, a.recordId);
    await enqueueEmail(
      {
        to: [delegate.email],
        subject: `Approval needed: ${link.ref} ${link.title}`.slice(0, 250),
        text: `${actor.name} delegated their approval of ${link.ref} "${link.title}" (${a.level}) to you. Decide it on their behalf in My approvals.\n\n${appUrl()}/approvals`,
        entityType: ENTITY[kind],
        entityId: a.recordId,
      },
      tx,
    );
    return delegate;
  });
}

/** The approver takes a delegated approval back; works whatever the Delegation settings say. */
export async function takeBackLevelApproval(kind: LevelKind, approvalId: string, actor: Actor) {
  const Err = ERROR[kind];
  await db.$transaction(async (tx) => {
    const a = await load(tx, kind, approvalId);
    if (!a || a.approverId !== actor.id) throw new Err("Only the approver can take this approval back.");
    if (!a.delegatedToId) throw new Err("This approval is not delegated.");
    // Once decided, the delegation is part of the record and stays.
    if (a.decided) throw new Err("This approval has been decided.");
    await setDelegate(tx, kind, approvalId, null);
    await record(tx, kind, a.recordId, actor, "delegation_taken_back", `${a.level} · Taken back from ${a.delegatedToName ?? "the delegate"}`);
  });
}
