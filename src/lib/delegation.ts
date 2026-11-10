// Approval delegation: an approver hands their request approvals and CAB votes to someone else
// for a period. One hop only: a delegate cannot pass on what was delegated to them. Both the
// approver and the delegate may decide while the delegation runs; history says who acted.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";

type Tx = Prisma.TransactionClient | typeof db;

export class DelegationError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** People who have delegated their approvals to `userId` right now. */
export async function delegatorsOf(tx: Tx, userId: string, now = new Date()) {
  const rows = await tx.approvalDelegation.findMany({
    where: { delegateId: userId, startsAt: { lte: now }, endsAt: { gt: now } },
    select: { delegatorId: true, delegator: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.delegatorId, name: r.delegator.name }));
}

/** Everyone whose approvals `userId` may decide now: themself plus their delegators. */
export async function approverIdsFor(tx: Tx, userId: string, now = new Date()) {
  return [userId, ...(await delegatorsOf(tx, userId, now)).map((d) => d.id)];
}

/** The active delegates of these approvers (for notifying them of new approvals). */
export async function delegatesOf(tx: Tx, approverIds: string[], now = new Date()) {
  if (!approverIds.length) return [];
  const rows = await tx.approvalDelegation.findMany({
    where: { delegatorId: { in: approverIds }, startsAt: { lte: now }, endsAt: { gt: now }, delegate: { isActive: true } },
    select: { delegate: { select: { id: true, email: true } } },
  });
  return rows.map((r) => r.delegate);
}

/**
 * Whether `actorId` may decide an approval assigned to `approverId`, and on whose behalf.
 * Returns null when they may not.
 */
export async function actingFor(tx: Tx, approverId: string, actorId: string | null, now = new Date()): Promise<{ onBehalfOf: string | null } | null> {
  if (!actorId) return null;
  if (approverId === actorId) return { onBehalfOf: null };
  const d = await tx.approvalDelegation.findFirst({
    where: { delegatorId: approverId, delegateId: actorId, startsAt: { lte: now }, endsAt: { gt: now } },
    select: { delegator: { select: { name: true } } },
  });
  return d ? { onBehalfOf: d.delegator.name } : null;
}

export async function addDelegation(delegatorId: string, input: { delegateId: string; startsAt: Date; endsAt: Date; reason: string | null }) {
  const errors: Record<string, string[]> = {};
  if (!(input.endsAt > input.startsAt)) errors.endsAt = ["Must be after the start."];
  if (input.endsAt.getTime() - input.startsAt.getTime() > 366 * 86_400_000) errors.endsAt = ["Delegate for a year at most."];
  if (input.delegateId === delegatorId) errors.delegateId = ["Choose someone else."];
  if (Object.keys(errors).length) throw new DelegationError("Check the highlighted fields.", errors);
  const delegate = await db.user.findUnique({ where: { id: input.delegateId }, select: { isActive: true, loginEnabled: true } });
  if (!delegate?.isActive || !delegate.loginEnabled) throw new DelegationError("Choose an active person who can sign in.", { delegateId: ["Choose an active person who can sign in."] });
  // Only one delegation may run at a time for each person. (Chains do not pass on: a delegate
  // only acts for the people who delegated to them directly.)
  const overlap = await db.approvalDelegation.findFirst({
    where: { delegatorId, startsAt: { lt: input.endsAt }, endsAt: { gt: input.startsAt } },
    select: { id: true },
  });
  if (overlap) throw new DelegationError("You already delegate your approvals for part of this period.", { startsAt: ["Overlaps another delegation."] });
  const row = await db.approvalDelegation.create({ data: { delegatorId, ...input } });
  await audit({ actorId: delegatorId, action: "create", entityType: "ApprovalDelegation", entityId: row.id, changes: { delegateId: input.delegateId, startsAt: input.startsAt, endsAt: input.endsAt } });
  return row;
}

/** Ends a delegation now (or removes one that has not started). Only its owner may. */
export async function endDelegation(delegatorId: string, id: string, now = new Date()) {
  const row = await db.approvalDelegation.findFirst({ where: { id, delegatorId } });
  if (!row) throw new DelegationError("That delegation is not yours.");
  if (row.startsAt > now) await db.approvalDelegation.delete({ where: { id } });
  else if (row.endsAt > now) await db.approvalDelegation.update({ where: { id }, data: { endsAt: now } });
  await audit({ actorId: delegatorId, action: "delete", entityType: "ApprovalDelegation", entityId: id });
}
