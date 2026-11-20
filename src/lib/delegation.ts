// Approval delegation: an approver hands their request approvals and CAB votes to someone else
// for a period. One hop only: a delegate cannot pass on what was delegated to them. Both the
// approver and the delegate may decide while the delegation runs; history says who acted.
// Phase 257: the reference's Delegation settings (Setup > Automation > Delegation) apply here, so
// every decision, list and notification that goes through these functions follows them: with
// delegation off, delegations count for nothing; with "original approver may act" off, the
// approver waits while a delegate who can act covers for them.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";

type Tx = Prisma.TransactionClient | typeof db;

export class DelegationError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

/** A delegate who can act: active, can sign in, not anonymized. */
const ABLE_DELEGATE: Prisma.UserWhereInput = { isActive: true, loginEnabled: true, anonymizedAt: null };

const running = (now: Date) => ({ startsAt: { lte: now }, endsAt: { gt: now } });

/** People who have delegated their approvals to `userId` right now. */
export async function delegatorsOf(tx: Tx, userId: string, now = new Date()) {
  if (!(await getSetting("delegation", tx)).enabled) return [];
  const rows = await tx.approvalDelegation.findMany({
    where: { delegateId: userId, ...running(now) },
    select: { delegatorId: true, delegator: { select: { name: true } } },
  });
  return rows.map((r) => ({ id: r.delegatorId, name: r.delegator.name }));
}

/**
 * Whether `approverId` is waiting while someone covers: "original approver may act" is off and a
 * delegation of theirs runs now to a delegate who can act. A delegate who cannot (left, locked out)
 * never leaves the approval with nobody to decide it.
 */
export async function coveredByDelegate(tx: Tx, approverId: string, now = new Date()) {
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled || rules.originalApproverActs) return false;
  return Boolean(await tx.approvalDelegation.findFirst({ where: { delegatorId: approverId, ...running(now), delegate: ABLE_DELEGATE }, select: { id: true } }));
}

/** Everyone whose approvals `userId` may decide now: themself (unless covered) plus their delegators. */
export async function approverIdsFor(tx: Tx, userId: string, now = new Date()) {
  const self = (await coveredByDelegate(tx, userId, now)) ? [] : [userId];
  return [...self, ...(await delegatorsOf(tx, userId, now)).map((d) => d.id)];
}

/** The active delegates of these approvers (for notifying them of new approvals). */
export async function delegatesOf(tx: Tx, approverIds: string[], now = new Date()) {
  if (!approverIds.length || !(await getSetting("delegation", tx)).enabled) return [];
  const rows = await tx.approvalDelegation.findMany({
    where: { delegatorId: { in: approverIds }, ...running(now), delegate: { isActive: true } },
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
  if (approverId === actorId) return (await coveredByDelegate(tx, approverId, now)) ? null : { onBehalfOf: null };
  if (!(await getSetting("delegation", tx)).enabled) return null;
  const d = await tx.approvalDelegation.findFirst({
    where: { delegatorId: approverId, delegateId: actorId, ...running(now) },
    select: { delegator: { select: { name: true } } },
  });
  return d ? { onBehalfOf: d.delegator.name } : null;
}

/** Why `userType` may not set up a delegation now, or null when they may. */
export async function delegationRefusal(userType: string, tx: Tx = db) {
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled) return "Approval delegation is turned off.";
  if (userType === "TECHNICIAN" ? !rules.technicians : !rules.requesters) return `${userType === "TECHNICIAN" ? "Technicians" : "Requesters"} cannot set up delegation.`;
  return null;
}

export async function addDelegation(delegatorId: string, input: { delegateId: string; startsAt: Date; endsAt: Date; reason: string | null }) {
  // Phase 257: only when delegation is on and the person's kind may set it up.
  const delegator = await db.user.findUnique({ where: { id: delegatorId }, select: { userType: true } });
  const refused = await delegationRefusal(delegator?.userType ?? "REQUESTER");
  if (refused) throw new DelegationError(refused);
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

/** Ends a delegation now (or removes one that has not started). Only its owner may, whatever the settings. */
export async function endDelegation(delegatorId: string, id: string, now = new Date()) {
  const row = await db.approvalDelegation.findFirst({ where: { id, delegatorId } });
  if (!row) throw new DelegationError("That delegation is not yours.");
  if (row.startsAt > now) await db.approvalDelegation.delete({ where: { id } });
  else if (row.endsAt > now) await db.approvalDelegation.update({ where: { id }, data: { endsAt: now } });
  await audit({ actorId: delegatorId, action: "delete", entityType: "ApprovalDelegation", entityId: id });
}
