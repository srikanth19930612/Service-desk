// The decisions waiting on a person: request and problem approvals and CAB votes, their own and those
// delegated to them. Server-side only (it queries the database). The approvals page lists
// them and the portal rail counts them, both with these filters.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { approvalScopeFor, approverIdsFor, type ApprovalScope } from "@/lib/delegation";
import { pendingProblemApprovalWhereIn } from "@/lib/problems/approvals";
import { pendingReleaseApprovalWhereIn } from "@/lib/releases/approvals";
import { pendingChangeApprovalWhereIn } from "@/lib/changes/approvals";
import { pendingPurchases } from "@/lib/purchases/pending";
import { pendingSignOffs } from "@/lib/stage-roles";

/**
 * A request an approval can still be decided on: not in the trash and not completed (resolved,
 * closed or canceled). A completed request's pending approval waits again if it is reopened.
 */
export const DECIDABLE_REQUEST: Prisma.RequestWhereInput = { isDeleted: false, status: { statusType: { not: "COMPLETED" } } };

/** DECIDABLE_REQUEST for a request already loaded. */
export function isDecidable(request: { isDeleted: boolean; status: { statusType: string } }) {
  return !request.isDeleted && request.status.statusType !== "COMPLETED";
}

/** Pending approvals on live stages of requests still open, for these approvers. */
export function pendingApprovalWhere(ids: string[]): Prisma.ApprovalWhereInput {
  return { approverId: { in: ids }, status: "PENDING", stage: { isActive: true, request: DECIDABLE_REQUEST } };
}

/** Phase 261: pending approvals on live stages of open requests, within a person's scope (approvalScopeFor). */
export function pendingApprovalWhereIn(scope: ApprovalScope): Prisma.ApprovalWhereInput {
  return { AND: [scope, { status: "PENDING", stage: { isActive: true, request: DECIDABLE_REQUEST } }] };
}

/** Pending CAB votes in the current round of changes at the CAB stage, for these approvers. */
export function pendingCabVoteWhere(ids: string[]): Prisma.CabVoteWhereInput {
  return { approverId: { in: ids }, decision: "PENDING", round: { isCurrent: true, status: "PENDING", change: { isDeleted: false, stage: "cab" } } };
}

/**
 * How many request, problem, change and release approvals, CAB votes and change or release stage
 * sign-offs wait on this person (delegations included for approvals and votes; ad-hoc delegations,
 * Phase 261-262, for approvals). The approvals page lists them with the same filters.
 */
export async function pendingApprovalCount(userId: string): Promise<number> {
  const ids = await approverIdsFor(db, userId);
  const scope = await approvalScopeFor(db, userId);
  const [approvals, problems, releases, changes, votes, signOffs, purchases] = await Promise.all([
    db.approval.count({ where: pendingApprovalWhereIn(scope) }),
    db.problemApproval.count({ where: pendingProblemApprovalWhereIn(scope) }),
    db.releaseApproval.count({ where: pendingReleaseApprovalWhereIn(scope) }),
    db.changeApproval.count({ where: pendingChangeApprovalWhereIn(scope) }),
    db.cabVote.count({ where: pendingCabVoteWhere(ids) }),
    pendingSignOffs(userId),
    // Phase 505: purchase orders whose current step is the person's.
    pendingPurchases(userId),
  ]);
  return approvals + problems + releases + changes + votes + signOffs.length + purchases.length;
}

export type PendingDecision = { key: string; kind: "request" | "problem" | "change" | "release" | "purchase"; number: number; title: string; what: string; at: Date | null; /** Where it is decided, when that is not the approvals page. */ href?: string };

/**
 * Phase 435: the decisions waiting on this person for Home, the oldest first, with the same filters
 * as the approvals page and the count above. A stage sign-off keeps no date, so it comes last.
 */
export async function pendingDecisions(userId: string, take: number): Promise<PendingDecision[]> {
  const [ids, scope] = await Promise.all([approverIdsFor(db, userId), approvalScopeFor(db, userId)]);
  const oldest = { orderBy: { createdAt: "asc" as const }, take };
  const record = { select: { number: true, title: true } };
  const [requests, problems, releases, changes, votes, signOffs, purchases] = await Promise.all([
    db.approval.findMany({ where: pendingApprovalWhereIn(scope), ...oldest, select: { id: true, createdAt: true, stage: { select: { request: { select: { number: true, subject: true } } } } } }),
    db.problemApproval.findMany({ where: pendingProblemApprovalWhereIn(scope), ...oldest, select: { id: true, createdAt: true, level: { select: { problem: record } } } }),
    db.releaseApproval.findMany({ where: pendingReleaseApprovalWhereIn(scope), ...oldest, select: { id: true, createdAt: true, level: { select: { release: record } } } }),
    db.changeApproval.findMany({ where: pendingChangeApprovalWhereIn(scope), ...oldest, select: { id: true, createdAt: true, level: { select: { change: record } } } }),
    db.cabVote.findMany({ where: pendingCabVoteWhere(ids), orderBy: { round: { createdAt: "asc" } }, take, select: { id: true, round: { select: { createdAt: true, change: record } } } }),
    pendingSignOffs(userId),
    pendingPurchases(userId),
  ]);
  const all: PendingDecision[] = [
    ...requests.map((a) => ({ key: a.id, kind: "request" as const, number: a.stage.request.number, title: a.stage.request.subject, what: "Request approval", at: a.createdAt })),
    ...problems.map((a) => ({ key: a.id, kind: "problem" as const, ...a.level.problem, what: "Problem approval", at: a.createdAt })),
    ...releases.map((a) => ({ key: a.id, kind: "release" as const, ...a.level.release, what: "Release approval", at: a.createdAt })),
    ...changes.map((a) => ({ key: a.id, kind: "change" as const, ...a.level.change, what: "Change approval", at: a.createdAt })),
    ...votes.map((v) => ({ key: v.id, kind: "change" as const, ...v.round.change, what: "CAB vote", at: v.round.createdAt })),
    ...signOffs.map((s) => ({ key: `${s.module}-${s.id}-${s.stage}`, kind: s.module === "CHANGE" ? ("change" as const) : ("release" as const), number: s.number, title: s.title, what: `${s.stageLabel} sign-off`, at: null })),
    ...purchases.map((p) => ({ key: p.id, kind: "purchase" as const, number: p.number, title: p.title, what: "Purchase order approval", at: p.createdAt, href: `/purchases/${p.id}` })),
  ];
  return all.sort((a, b) => (a.at?.getTime() ?? Infinity) - (b.at?.getTime() ?? Infinity)).slice(0, take);
}
