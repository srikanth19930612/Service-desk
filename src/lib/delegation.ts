// Approval delegation: an approver hands their request approvals and CAB votes to someone else
// for a period. One hop only: a delegate cannot pass on what was delegated to them. Both the
// approver and the delegate may decide while the delegation runs; history says who acted.
// Phase 257: the reference's Delegation settings (Setup > Automation > Delegation) apply here, so
// every decision, list and notification that goes through these functions follows them: with
// delegation off, delegations count for nothing; with "original approver may act" off, the
// approver waits while a delegate who can act covers for them. Phase 260: an approver on leave with
// no delegation of their own is covered by the holder of the organization role the settings name.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { domainOf, PUBLIC_MAIL_DOMAINS } from "@/lib/customers/domains";
import { customerIdForEmail } from "@/lib/customers/service";
import { db } from "@/lib/db";
import { holdersFor } from "@/lib/org-roles";
import { LEAVE_ONLY } from "@/lib/requests/leave-delegation";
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

/** Phase 504: said for an address nobody has and for a person of another company alike, so the answer tells nothing. */
export const NOBODY_TO_COVER = "No active person you may hand this to has that email address.";

/**
 * Phase 504: whether `delegateId` may be handed an approval of `delegatorId`: they read the request
 * and decide it. A technician may; anyone else only within the same company. A person's company is
 * the customer they, or their site, or their mail domain belong to. Two people of no customer, on a
 * desk that has customers, must at least write from the same company mail domain.
 */
export async function mayCover(tx: Tx, delegatorId: string, delegateId: string): Promise<boolean> {
  const select = { userType: true, email: true, customerId: true, site: { select: { customerId: true } } } as const;
  const from = await tx.user.findUnique({ where: { id: delegatorId }, select });
  const to = await tx.user.findUnique({ where: { id: delegateId }, select });
  if (!from || !to) return false;
  if (to.userType === "TECHNICIAN") return true;
  const companyOf = async (p: typeof from) => p.customerId ?? p.site?.customerId ?? (await customerIdForEmail(tx, p.email));
  const fromCompany = await companyOf(from);
  const toCompany = await companyOf(to);
  if (fromCompany || toCompany) return fromCompany === toCompany;
  if (!(await tx.customer.findFirst({ select: { id: true } }))) return true;
  const domain = domainOf(from.email);
  return domain !== null && !PUBLIC_MAIL_DOMAINS.has(domain) && domain === domainOf(to.email);
}

const running = (now: Date) => ({ startsAt: { lte: now }, endsAt: { gt: now } });

type Rules = Awaited<ReturnType<typeof getSetting<"delegation">>>;

/** The organization role the Delegation settings send absent approvers' approvals to, or null. */
const coverRole = (rules: Rules) => (rules.enabled && rules.approvals === "orgRole" && rules.approvalsRoleId ? rules.approvalsRoleId : null);

/**
 * Phase 260, the reference's Delegate Approvals to an organization role: who covers `approverId` now
 * through the role - the role's holder for the approver's own site or department, able to act - when
 * the approver is on leave (a leave type, or none) and has no delegation of their own running (theirs
 * always wins). Null when nobody does. One hop: the holder is not looked at in turn.
 */
export async function roleCover(tx: Tx, approverId: string, now = new Date(), rules?: Rules): Promise<{ id: string; email: string } | null> {
  const roleId = coverRole(rules ?? (await getSetting("delegation", tx)));
  if (!roleId) return null;
  if (await tx.approvalDelegation.findFirst({ where: { delegatorId: approverId, ...running(now) }, select: { id: true } })) return null;
  if (!(await tx.technicianUnavailability.findFirst({ where: { userId: approverId, ...running(now), ...LEAVE_ONLY }, select: { id: true } }))) return null;
  const approver = await tx.user.findUnique({ where: { id: approverId }, select: { siteId: true, departmentId: true } });
  if (!approver) return null;
  const holderId = (await holdersFor(tx, [roleId], { siteId: approver.siteId, departmentId: approver.departmentId, groupId: null }))[roleId];
  if (!holderId || holderId === approverId) return null;
  return tx.user.findFirst({ where: { id: holderId, ...ABLE_DELEGATE }, select: { id: true, email: true } });
}

/** Approvers `holderId` covers now through the organization role (Phase 260). */
async function coveredThroughRole(tx: Tx, holderId: string, now: Date, rules: Rules) {
  const roleId = coverRole(rules);
  // Only someone holding the role somewhere can cover anyone.
  if (!roleId || !(await tx.orgRoleHolder.findFirst({ where: { roleId, userId: holderId }, select: { id: true } }))) return [];
  const absent = await tx.technicianUnavailability.findMany({
    where: { ...running(now), ...LEAVE_ONLY, userId: { not: holderId } },
    select: { userId: true, user: { select: { name: true } } },
    distinct: ["userId"],
  });
  const out: { id: string; name: string }[] = [];
  for (const a of absent) if ((await roleCover(tx, a.userId, now, rules))?.id === holderId) out.push({ id: a.userId, name: a.user.name });
  return out;
}

/** People whose approvals `userId` covers right now: those who delegated to them, and (Phase 260) absent approvers through the role. */
export async function delegatorsOf(tx: Tx, userId: string, now = new Date()) {
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled) return [];
  const rows = await tx.approvalDelegation.findMany({
    where: { delegateId: userId, ...running(now) },
    select: { delegatorId: true, delegator: { select: { name: true } } },
  });
  const explicit = rows.map((r) => ({ id: r.delegatorId, name: r.delegator.name }));
  const byRole = (await coveredThroughRole(tx, userId, now, rules)).filter((a) => !explicit.some((e) => e.id === a.id));
  return [...explicit, ...byRole];
}

/**
 * Whether `approverId` is waiting while someone covers: "original approver may act" is off and a
 * delegation of theirs runs now to a delegate who can act, or (Phase 260) a role holder covers them.
 * A delegate who cannot (left, locked out) never leaves the approval with nobody to decide it.
 */
export async function coveredByDelegate(tx: Tx, approverId: string, now = new Date()) {
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled || rules.originalApproverActs) return false;
  if (await tx.approvalDelegation.findFirst({ where: { delegatorId: approverId, ...running(now), delegate: ABLE_DELEGATE }, select: { id: true } })) return true;
  return Boolean(await roleCover(tx, approverId, now, rules));
}

/** Everyone whose approvals `userId` may decide now: themself (unless covered) plus those they cover. */
export async function approverIdsFor(tx: Tx, userId: string, now = new Date()) {
  const self = (await coveredByDelegate(tx, userId, now)) ? [] : [userId];
  return [...self, ...(await delegatorsOf(tx, userId, now)).map((d) => d.id)];
}

/** The active delegates of these approvers, and (Phase 260) role holders covering them (for notifying them of new approvals). */
export async function delegatesOf(tx: Tx, approverIds: string[], now = new Date()) {
  if (!approverIds.length) return [];
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled) return [];
  const rows = await tx.approvalDelegation.findMany({
    where: { delegatorId: { in: approverIds }, ...running(now), delegate: { isActive: true } },
    select: { delegate: { select: { id: true, email: true } } },
  });
  const out = rows.map((r) => r.delegate);
  if (coverRole(rules)) {
    for (const id of approverIds) {
      const holder = await roleCover(tx, id, now, rules);
      if (holder && !out.some((d) => d.id === holder.id)) out.push(holder);
    }
  }
  return out;
}

/**
 * Whether `actorId` may decide an approval assigned to `approverId`, and on whose behalf.
 * Returns null when they may not.
 */
export async function actingFor(tx: Tx, approverId: string, actorId: string | null, now = new Date()): Promise<{ onBehalfOf: string | null } | null> {
  if (!actorId) return null;
  if (approverId === actorId) return (await coveredByDelegate(tx, approverId, now)) ? null : { onBehalfOf: null };
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled) return null;
  const d = await tx.approvalDelegation.findFirst({
    where: { delegatorId: approverId, delegateId: actorId, ...running(now) },
    select: { delegator: { select: { name: true } } },
  });
  if (d) return { onBehalfOf: d.delegator.name };
  // Phase 260: the role holder covering an absent approver.
  if ((await roleCover(tx, approverId, now, rules))?.id !== actorId) return null;
  const approver = await tx.user.findUnique({ where: { id: approverId }, select: { name: true } });
  return { onBehalfOf: approver?.name ?? null };
}

// Phase 261: ad-hoc delegation of one approval (request; Phase 262 problem, change and release levels)

/** Ad-hoc delegations count only while delegation and ad-hoc delegation are both on. */
const adHocOn = (rules: Rules) => rules.enabled && rules.adHoc;

/**
 * Whether `actorId` may decide (or ask about) this approval (of any kind), and on whose behalf: its
 * ad-hoc delegate (able to act) first, for the approver; the approver themself unless they may not
 * act while it is delegated; then everyone `actingFor` allows (their own delegates, a role holder).
 */
export async function actingForApproval(tx: Tx, approval: { approverId: string; delegatedToId: string | null }, actorId: string | null, now = new Date()) {
  if (!actorId) return null;
  const rules = await getSetting("delegation", tx);
  if (adHocOn(rules) && approval.delegatedToId && (await tx.user.findFirst({ where: { id: approval.delegatedToId, ...ABLE_DELEGATE }, select: { id: true } }))) {
    if (actorId === approval.delegatedToId) {
      const approver = await tx.user.findUnique({ where: { id: approval.approverId }, select: { name: true } });
      return { onBehalfOf: approver?.name ?? null };
    }
    if (actorId === approval.approverId && !rules.originalApproverActs) return null;
  }
  return actingFor(tx, approval.approverId, actorId, now);
}

/**
 * Phase 262: a filter of the fields every approval model shares (request approvals and problem,
 * change and release approval levels: approverId, delegatedToId, delegatedTo), so one scope serves
 * them all.
 */
type ScopePart =
  | { approverId: string | { in: string[] } }
  | { approverId: string; NOT: { delegatedToId: { not: null }; delegatedTo: Prisma.UserWhereInput } }
  | { delegatedToId: string; delegatedTo: Prisma.UserWhereInput }
  | { approverId: string; delegatedToId: { not: null } };
export type ApprovalScope = { OR: ScopePart[] } | { id: string };

/**
 * Phase 262: the approver's own approvals they delegated ad hoc, of any kind. My approvals lists the
 * waiting ones to take back (not to decide): with "original approver may act" off they are out of
 * the approver's scope, and taking back must stay possible whatever the settings.
 */
export const delegatedByScope = (userId: string): ApprovalScope => ({ OR: [{ approverId: userId, delegatedToId: { not: null } }] });

/**
 * The approvals `userId` may decide now (of any kind), as a filter that says the same as
 * `actingForApproval`: their own (unless delegated away to an able delegate while the original
 * approver may not act), those of the people they cover, and those delegated to them ad hoc.
 */
export async function approvalScopeFor(tx: Tx, userId: string, now = new Date()): Promise<ApprovalScope> {
  const rules = await getSetting("delegation", tx);
  const ids = await approverIdsFor(tx, userId, now);
  const others = ids.filter((id) => id !== userId);
  const parts: ScopePart[] = [];
  if (ids.includes(userId)) {
    const awayFromMe = adHocOn(rules) && !rules.originalApproverActs;
    parts.push(awayFromMe ? { approverId: userId, NOT: { delegatedToId: { not: null }, delegatedTo: ABLE_DELEGATE } } : { approverId: userId });
  }
  if (others.length) parts.push({ approverId: { in: others } });
  if (adHocOn(rules)) parts.push({ delegatedToId: userId, delegatedTo: ABLE_DELEGATE });
  return parts.length ? { OR: parts } : { id: "" };
}

/** Phase 262: whether ad-hoc delegation of single approvals is allowed now (Delegation settings). */
export async function adHocDelegationOn(tx: Tx = db) {
  return adHocOn(await getSetting("delegation", tx));
}

/** The ad-hoc delegate of an approval who should hear about it (reminders): active and able, while it counts. */
export async function adHocDelegateOf(tx: Tx, delegatedToId: string | null) {
  if (!delegatedToId || !adHocOn(await getSetting("delegation", tx))) return null;
  return tx.user.findFirst({ where: { id: delegatedToId, ...ABLE_DELEGATE }, select: { id: true, email: true, name: true } });
}

/** Why `userType` may not set up a delegation now, or null when they may. */
export async function delegationRefusal(userType: string, tx: Tx = db) {
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled) return "Approval delegation is turned off.";
  if (userType === "TECHNICIAN" ? !rules.technicians : !rules.requesters) return `${userType === "TECHNICIAN" ? "Technicians" : "Requesters"} cannot set up delegation.`;
  return null;
}

/** `delegateId` is "" for an address nobody has: it goes through the same checks in the same order, so the answers cannot differ (Phase 506). */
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
  if (!(await mayCover(db, delegatorId, input.delegateId))) throw new DelegationError("Check the highlighted fields.", { delegateId: [NOBODY_TO_COVER] });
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
