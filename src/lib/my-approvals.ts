// The decisions waiting on a person: request and problem approvals and CAB votes, their own and those
// delegated to them. Server-side only (it queries the database). The approvals page lists
// them and the portal rail counts them, both with these filters.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { approvalScopeFor, approverIdsFor, type ApprovalScope } from "@/lib/delegation";
import { pendingProblemApprovalWhereIn } from "@/lib/problems/approvals";
import { pendingReleaseApprovalWhereIn } from "@/lib/releases/approvals";
import { pendingChangeApprovalWhereIn } from "@/lib/changes/approvals";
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
  const [approvals, problems, releases, changes, votes, signOffs] = await Promise.all([
    db.approval.count({ where: pendingApprovalWhereIn(scope) }),
    db.problemApproval.count({ where: pendingProblemApprovalWhereIn(scope) }),
    db.releaseApproval.count({ where: pendingReleaseApprovalWhereIn(scope) }),
    db.changeApproval.count({ where: pendingChangeApprovalWhereIn(scope) }),
    db.cabVote.count({ where: pendingCabVoteWhere(ids) }),
    pendingSignOffs(userId),
  ]);
  return approvals + problems + releases + changes + votes + signOffs.length;
}
