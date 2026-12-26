// Phase 399: a requester escalates their own open request from the portal (Escalate, with a
// reason) when they are not happy with how it is going. It goes to:
// - the assigned technician's manager (their Reporting to), while Setup > Portal settings says so,
//   and only a manager who is an active technician (the mail links to the console page);
// - the escalation contacts picked there: technicians, and a technician group;
// - with nobody in either, the request's technician, else its group, so it is never unheard.
// The requester is never among them (the desk stays quiet to requesters: they read it in the portal).
//
// One escalation is open at a time. A technician marks it handled (with an optional note), and
// completing the request by any route ends it too (see updateRequest). Each one stays in the
// request's history (the audit log): who raised it, why and who it went to.
//
// Phase 400: a technician who cannot resolve a request escalates it from the console (Escalate, with a
// reason). It goes to their own manager (while Setup says so), the same escalation contacts, and
// anyone they pick: more technicians, and a group in place of the Setup one. It is internal: the
// requester gets no mail or notice, and the portal only says the service desk escalated it (in place
// of the Escalate form, as one escalation is open at a time). With nobody to
// send it to, it is refused. It shares the open slot with requester escalations (one at a time).
//
// Phase 447: the escalation takes the request with it. "The manager" is the one above whoever holds
// the request (./escalation-chain: a manager on leave or switched off is passed over), the request is
// assigned to them (while Setup says so), and the mail carries the whole conversation. When that
// manager cannot deal with it either, it is passed up to their own manager, and so on to the top
// (passEscalationUp, from the request page). An SLA level can do the same by the clock (escalateOnTime).
//
// Callers check the person's rights: the requester escalates their own request (portalRequestWhere),
// a technician one they may edit; marking it handled needs the right to edit the request, or being
// one of the people it went to.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { noticeFor } from "@/lib/notifications";
import { conversationForMail } from "./conversation-mail";
import { inCircle, nextManager, type ChainPerson } from "./escalation-chain";
import { recordHistory } from "./history";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { mayView } from "./mentions";
import { formatRef } from "./ref";
import { groupAddresses, RequestError, SYSTEM_ACTOR, updateRequest, type Actor } from "./service";

type Tx = Prisma.TransactionClient | typeof db;

/** What clears an escalation: marked handled here, or the request completed (updateRequest does the same). */
export const ESCALATION_CLEARED = {
  escalationRaisedAt: null,
  escalationRaisedById: null,
  escalationReason: null,
  escalationToIds: [],
  escalationToGroupId: null,
  escalationByTechnician: false,
} satisfies Prisma.RequestUncheckedUpdateManyInput;

/** The history entry an escalation's end leaves: the portal lists the requester's own only. */
export const escalationHandledAction = (byTechnician: boolean) => (byTechnician ? "request.technician_escalation_handled" : "request.escalation_handled");

export const ESCALATION_REASON_MAX = 2000;

type PortalEscalation = { escalateToManager: boolean; escalateTransfer?: boolean; escalationUserIds: string[]; escalationGroupId: string };

export type EscalationRecipients = {
  /** The people it went to, by name, in order: the manager first, then the contacts. */
  people: { id: string; name: string; email: string }[];
  /**
   * The technician group it went to (the Setup contact group, or the request's own as the last
   * resort), only while it has somewhere to send: its email, or active members. `members` are its
   * active members, who get a bell notice even when the mail goes to the group's own address.
   */
  group: { id: string; name: string; emails: string[]; members: { id: string; email: string }[] } | null;
  /** True when nobody was set up and it went to the request's own technician or group. */
  fallback: boolean;
  /** The manager it went to, when there is one: the request is assigned to them (Phase 447). */
  manager?: ChainPerson;
};

const TECH = { isActive: true, userType: "TECHNICIAN" } as const;
const PERSON = { id: true, name: true, email: true } as const;

/** The group, with where its mail goes and its active members; null when it has neither. */
async function recipientGroup(tx: Tx, where: Prisma.TechnicianGroupWhereInput, excludeIds: string[]) {
  const g = await tx.technicianGroup.findFirst({ where, select: { id: true, name: true, members: { select: { user: { select: { id: true, email: true, isActive: true } } } } } });
  if (!g) return null;
  // The requester's (or the escalating technician's) own address does not count: they may be in the group.
  const own = new Set((await tx.user.findMany({ where: { id: { in: excludeIds } }, select: { email: true } })).map((u) => u.email.toLowerCase()));
  const emails = (await groupAddresses(tx, g.id)).filter((e) => !own.has(e.toLowerCase()));
  const members = g.members.map((m) => m.user).filter((u) => u.isActive && !excludeIds.includes(u.id)).map(({ id, email }) => ({ id, email }));
  return emails.length ? { id: g.id, name: g.name, emails, members } : null;
}

/** Who a requester's escalation of this request goes to, as the portal settings say now. */
export async function escalationRecipients(
  tx: Tx,
  request: { requesterId: string; technicianId: string | null; groupId: string | null },
  portal: PortalEscalation,
): Promise<EscalationRecipients> {
  const people: EscalationRecipients["people"] = [];
  const add = (p: { id: string; name: string; email: string } | null) => {
    if (p && p.id !== request.requesterId && !people.some((x) => x.id === p.id)) people.push(p);
  };
  const manager = portal.escalateToManager ? ((await nextManager(tx, request.technicianId, [request.requesterId])) ?? undefined) : undefined;
  if (manager) add(manager);
  if (portal.escalationUserIds.length) {
    const contacts = await tx.user.findMany({ where: { id: { in: portal.escalationUserIds }, ...TECH }, select: PERSON });
    // In the order Setup lists them.
    for (const id of portal.escalationUserIds) add(contacts.find((c) => c.id === id) ?? null);
  }
  let group: EscalationRecipients["group"] = null;
  if (portal.escalationGroupId) group = await recipientGroup(tx, { id: portal.escalationGroupId, isActive: true }, [request.requesterId]);
  if (people.length || group) return { people, group, fallback: false, manager };

  // Nobody set up (or nobody active): the request's own technician, else its group.
  if (request.technicianId) add(await tx.user.findFirst({ where: { id: request.technicianId, ...TECH }, select: PERSON }));
  if (!people.length && request.groupId) group = await recipientGroup(tx, { id: request.groupId }, [request.requesterId]);
  return { people, group, fallback: true };
}

/** What a technician picks when escalating: more technicians, and a group in place of the Setup one. */
export type EscalationPicks = { userIds: string[]; groupId: string };

/**
 * Who a technician's escalation goes to: the manager above whoever holds the request (their own while
 * nobody does), while Setup sends escalations to managers, the Setup escalation contacts, then the technicians they picked; the group they picked,
 * else the Setup group. Each once, active technicians only, never them or the requester. No fallback:
 * with nobody, the caller refuses it.
 */
export async function technicianEscalationRecipients(
  tx: Tx,
  request: { requesterId: string; technicianId?: string | null },
  technicianId: string,
  portal: PortalEscalation,
  picks: EscalationPicks,
): Promise<EscalationRecipients> {
  const skip = [request.requesterId, technicianId];
  const people: EscalationRecipients["people"] = [];
  const add = (p: { id: string; name: string; email: string } | null) => {
    if (p && !skip.includes(p.id) && !people.some((x) => x.id === p.id)) people.push(p);
  };
  const manager = portal.escalateToManager ? ((await nextManager(tx, request.technicianId ?? technicianId, skip)) ?? undefined) : undefined;
  if (manager) add(manager);
  const ids = [...portal.escalationUserIds, ...picks.userIds];
  if (ids.length) {
    const found = await tx.user.findMany({ where: { id: { in: ids }, ...TECH }, select: PERSON });
    for (const id of ids) add(found.find((c) => c.id === id) ?? null);
  }
  const groupId = picks.groupId || portal.escalationGroupId;
  const group = groupId ? await recipientGroup(tx, { id: groupId, isActive: true }, skip) : null;
  return { people, group, fallback: false, manager };
}

/** Whether this person is one the open escalation went to: named, or an active member of its group. */
export async function isEscalationRecipient(tx: Tx, request: { escalationToIds: string[]; escalationToGroupId: string | null }, userId: string) {
  if (request.escalationToIds.includes(userId)) return true;
  if (!request.escalationToGroupId) return false;
  const member = await tx.technicianGroupMember.findFirst({ where: { groupId: request.escalationToGroupId, userId, user: { isActive: true } }, select: { userId: true } });
  return Boolean(member);
}

/** "Ann Lee, Bo Diaz and the Network group": who it went to, in words ("" for nobody). */
export function describeRecipients(to: { people: { name: string }[]; group: { name: string } | null }) {
  const parts = [...to.people.map((p) => p.name), ...(to.group ? [`the ${to.group.name} group`] : [])];
  if (parts.length === 0) return "";
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

type Holding = { requesterId: string; technicianId: string | null; escalationToIds: string[] };

/**
 * Phase 447: the manager an open escalation can be passed up to, as whoever has it now would: above
 * the technician when it went to them, else above the last person it went to. A manager who has already
 * heard of it (an escalation contact, say) still gets it in their turn. Null at the top of the lines.
 */
export async function managerAbove(tx: Tx, request: Holding, actorId: string | null): Promise<ChainPerson | null> {
  const holder = request.technicianId && request.escalationToIds.includes(request.technicianId) ? request.technicianId : (request.escalationToIds[0] ?? request.technicianId);
  // Reporting lines that go round would bring it back down to where it started.
  if (!holder || (await inCircle(tx, holder))) return null;
  return nextManager(tx, holder, [request.requesterId, actorId]);
}

/** Assigns the request to the manager it went to. The escalation's own mail tells them, and the requester gets none. */
async function handOver(tx: Prisma.TransactionClient, requestId: string, heldBy: { id: string; name: string } | null, manager: ChainPerson, actor: Actor, text: string) {
  if (heldBy?.id === manager.id) return;
  const full = await updateRequest(requestId, { technicianId: manager.id }, SYSTEM_ACTOR, { tx, reason: `Escalated by ${actor.name}`, noLeaveMove: true, quietAssign: true });
  // Whoever had it finds out, unless they escalated it themselves.
  if (heldBy && heldBy.id !== actor.id && full.technicianId !== heldBy.id) {
    const prefixes = await getSetting("requests", tx);
    await noticeFor(tx, heldBy.id, { title: `[${formatRef(full, prefixes)}] Now with ${full.technician?.name ?? "nobody"}: ${full.subject}`, body: `${actor.name}: ${text}`, link: (await mayView(tx, heldBy.id, requestId)) ? `/requests/${full.number}` : null, entityType: "Request", entityId: requestId });
  }
}

/** The requester escalates. One open escalation at a time, and only on requests still open. */
export async function raiseEscalation(requestId: string, reason: string, actor: Actor & { id: string }) {
  const text = reason.trim();
  if (!text) throw new RequestError("Say why you are escalating it.", { reason: ["Say why you are escalating it."] });
  if (text.length > ESCALATION_REASON_MAX) throw new RequestError("Check the reason.", { reason: [`Keep it under ${ESCALATION_REASON_MAX} characters.`] });
  return db.$transaction(async (tx) => {
    const portal = await getSetting("portal", tx);
    if (!portal.allowEscalate) throw new RequestError("Escalating requests is turned off.");
    const r = await tx.request.findUnique({ where: { id: requestId }, select: { requesterId: true, technicianId: true, groupId: true, technician: { select: { id: true, name: true } } } });
    if (!r) throw new RequestError("Request not found.");
    const to = await escalationRecipients(tx, r, portal);
    // Claim it atomically: a second click, or a second tab, finds it already escalated.
    const claimed = await tx.request.updateMany({
      where: { id: requestId, escalationRaisedAt: null, isDeleted: false, archivedAt: null, mergedIntoId: null, status: { statusType: { not: "COMPLETED" } } },
      data: { escalationRaisedAt: new Date(), escalationRaisedById: actor.id, escalationReason: text, escalationToIds: to.people.map((p) => p.id), escalationToGroupId: to.group?.id ?? null },
    });
    if (claimed.count !== 1) throw new RequestError("This request cannot be escalated now, or it is already escalated.");
    await recordHistory(tx, requestId, actor, "request.escalated", { reason: text, to: describeRecipients(to) });
    if (to.manager && portal.escalateTransfer) await handOver(tx, requestId, r.technician, to.manager, actor, text);
    await sendEscalation(tx, requestId, "request.escalated", to, text, actor, r.technician?.name);
    return to;
  });
}

/** Mails the people and the group, with the whole conversation, and leaves bell notices. `from`: who had the request. */
async function sendEscalation(tx: Prisma.TransactionClient, requestId: string, event: string, to: EscalationRecipients, text: string, actor: Actor, from: string | undefined) {
  const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
  // Never the requester (nor the one escalating), whatever a group's address list holds.
  const own = new Set([full.requester.email.toLowerCase()]);
  const me = actor.id ? await tx.user.findUnique({ where: { id: actor.id }, select: { email: true } }) : null;
  if (me) own.add(me.email.toLowerCase());
  const emails = [...to.people.map((p) => p.email), ...(to.group?.emails ?? [])].filter((e) => !own.has(e.toLowerCase()));
  const prefixes = await getSetting("requests", tx);
  const conversation = await conversationForMail(tx, requestId);
  const mailed = await notifyRequest(
    tx,
    event,
    full,
    emails,
    prefixes,
    { "actor.name": actor.name, "escalation.reason": text, "escalation.to": describeRecipients(to), "escalation.from": from ?? "Unassigned", "request.conversation": conversation.text },
    { htmlValues: { "request.conversation": conversation.html }, attachments: conversation.files },
  );
  // The rule is off: a manager given the request still hears of it, by the usual "assigned" mail.
  if (to.manager && full.technicianId === to.manager.id && !mailed.includes(to.manager.email.toLowerCase())) {
    await notifyRequest(tx, "request.assigned.technician", full, [to.manager.email], prefixes, { "actor.name": actor.name });
  }
  // A group with its own address gets one mail there; its members still see it on the bell.
  // Only when the mail went out (the notice is on, the request not junk), as for everyone else.
  if (mailed.length && to.group) {
    const title = `[${formatRef(full, prefixes)}] Escalated by ${actor.name}: ${full.subject}`;
    for (const m of to.group.members) {
      if (mailed.includes(m.email.toLowerCase()) || to.people.some((p) => p.id === m.id)) continue;
      await noticeFor(tx, m.id, { title, body: text, link: `/requests/${full.number}`, entityType: "Request", entityId: requestId });
    }
  }
}

/** Phase 400: a technician escalates a request they may edit. Internal: the requester is not told. */
export async function raiseTechnicianEscalation(requestId: string, reason: string, picks: EscalationPicks, actor: Actor & { id: string }) {
  const text = reason.trim();
  if (!text) throw new RequestError("Say why you are escalating it.", { reason: ["Say why you are escalating it."] });
  if (text.length > ESCALATION_REASON_MAX) throw new RequestError("Check the reason.", { reason: [`Keep it under ${ESCALATION_REASON_MAX} characters.`] });
  return db.$transaction(async (tx) => {
    const r = await tx.request.findUnique({ where: { id: requestId }, select: { requesterId: true, technicianId: true, technician: { select: { id: true, name: true } } } });
    if (!r) throw new RequestError("Request not found.");
    const portal = await getSetting("portal", tx);
    const to = await technicianEscalationRecipients(tx, r, actor.id, portal, picks);
    if (!to.people.length && !to.group) {
      throw new RequestError("There is nobody to escalate it to. Pick a technician or a group, or set escalation contacts in Setup > Portal settings.", {
        userIds: ["Pick a technician or a group."],
      });
    }
    const claimed = await tx.request.updateMany({
      where: { id: requestId, escalationRaisedAt: null, isDeleted: false, archivedAt: null, mergedIntoId: null, status: { statusType: { not: "COMPLETED" } } },
      data: {
        escalationRaisedAt: new Date(),
        escalationRaisedById: actor.id,
        escalationReason: text,
        escalationToIds: to.people.map((p) => p.id),
        escalationToGroupId: to.group?.id ?? null,
        escalationByTechnician: true,
      },
    });
    if (claimed.count !== 1) throw new RequestError("This request cannot be escalated now, or it is already escalated.");
    await recordHistory(tx, requestId, actor, "request.escalated_by_technician", { reason: text, to: describeRecipients(to) });
    if (to.manager && portal.escalateTransfer) await handOver(tx, requestId, r.technician, to.manager, actor, text);
    await sendEscalation(tx, requestId, "request.escalated_by_technician", to, text, actor, r.technician?.name);
    return to;
  });
}

const HOLDING = { requesterId: true, technicianId: true, escalationToIds: true, escalationRaisedAt: true, technician: { select: { id: true, name: true } } } as const;
type Held = Prisma.RequestGetPayload<{ select: typeof HOLDING }>;

/** One step up on an open escalation: the next manager is told, and gets the request. Internal, whoever raised it. False when it changed meanwhile. */
async function stepUp(tx: Prisma.TransactionClient, requestId: string, r: Held, next: ChainPerson, text: string, actor: Actor, transfer: boolean) {
  // Claimed by who it went to: of two clicks at once only one moves it.
  const claimed = await tx.request.updateMany({
    where: { id: requestId, escalationRaisedAt: { not: null }, escalationToIds: { equals: r.escalationToIds }, isDeleted: false, archivedAt: null, mergedIntoId: null, status: { statusType: { not: "COMPLETED" } } },
    data: { escalationToIds: [next.id, ...r.escalationToIds.filter((id) => id !== next.id)] },
  });
  if (claimed.count !== 1) return false;
  await recordHistory(tx, requestId, actor, "request.escalation_passed", { reason: text, to: next.name });
  if (transfer) await handOver(tx, requestId, r.technician, next, actor, text);
  await sendEscalation(tx, requestId, "request.escalated_by_technician", { people: [next], group: null, fallback: false, manager: next }, text, actor, r.technician?.name);
  return true;
}

/** Phase 447: whoever has an open escalation passes it up to the next manager. The requester is not told. */
export async function passEscalationUp(requestId: string, reason: string, actor: Actor & { id: string }) {
  const text = reason.trim();
  if (!text) throw new RequestError("Say why it goes to the next manager.", { reason: ["Say why it goes to the next manager."] });
  if (text.length > ESCALATION_REASON_MAX) throw new RequestError("Check the reason.", { reason: [`Keep it under ${ESCALATION_REASON_MAX} characters.`] });
  return db.$transaction(async (tx) => {
    const portal = await getSetting("portal", tx);
    const r = await tx.request.findUnique({ where: { id: requestId }, select: HOLDING });
    if (!r?.escalationRaisedAt) throw new RequestError("This request has no open escalation.");
    const next = portal.escalateToManager ? await managerAbove(tx, r, actor.id) : null;
    if (!next) throw new RequestError("There is no manager above to send it to.");
    if (!(await stepUp(tx, requestId, r, next, text, actor, portal.escalateTransfer))) throw new RequestError("This escalation has changed. Load the page again.");
    return next;
  });
}

/**
 * Phase 447: an SLA level set to the technician's manager. Opens an escalation (internal), or passes the
 * open one up. Returns the manager, or null when there is none above (or nobody has the request).
 */
export async function escalateOnTime(tx: Prisma.TransactionClient, requestId: string, reason: string): Promise<ChainPerson | null> {
  const r = await tx.request.findUniqueOrThrow({ where: { id: requestId }, select: HOLDING });
  if (r.escalationRaisedAt) {
    const next = await managerAbove(tx, r, null);
    // Changed at this very moment, by hand: that change stands, and the other requests are still checked.
    return next && (await stepUp(tx, requestId, r, next, reason, SYSTEM_ACTOR, true)) ? next : null;
  }
  const manager = await nextManager(tx, r.technicianId, [r.requesterId]);
  if (!manager) return null;
  const claimed = await tx.request.updateMany({
    where: { id: requestId, escalationRaisedAt: null, isDeleted: false, archivedAt: null, mergedIntoId: null, status: { statusType: { not: "COMPLETED" } } },
    data: { escalationRaisedAt: new Date(), escalationRaisedById: null, escalationReason: reason, escalationToIds: [manager.id], escalationToGroupId: null, escalationByTechnician: true },
  });
  if (claimed.count !== 1) return null;
  await recordHistory(tx, requestId, SYSTEM_ACTOR, "request.escalated_by_technician", { reason, to: manager.name });
  await handOver(tx, requestId, r.technician, manager, SYSTEM_ACTOR, reason);
  await sendEscalation(tx, requestId, "request.escalated_by_technician", { people: [manager], group: null, fallback: false, manager }, reason, SYSTEM_ACTOR, r.technician?.name);
  return manager;
}

/** A technician marks the open escalation handled; it may be escalated again after. */
export async function closeEscalation(requestId: string, note: string, actor: Actor) {
  const text = note.trim().slice(0, ESCALATION_REASON_MAX);
  await db.$transaction(async (tx) => {
    const open = await tx.request.findUnique({ where: { id: requestId }, select: { escalationByTechnician: true } });
    const byTechnician = Boolean(open?.escalationByTechnician);
    // Only the escalation seen above: one raised in between is a different one.
    const cleared = await tx.request.updateMany({ where: { id: requestId, escalationRaisedAt: { not: null }, escalationByTechnician: byTechnician }, data: ESCALATION_CLEARED });
    if (cleared.count !== 1) throw new RequestError("This request has no open escalation.");
    await recordHistory(tx, requestId, actor, escalationHandledAction(byTechnician), { note: text || "No note" });
    // A technician's escalation is internal: the requester hears nothing of it.
    if (byTechnician) return;
    const full = await tx.request.findUniqueOrThrow({ where: { id: requestId }, include: NOTIFY_INCLUDE });
    // Off until an admin switches it on (Setup > Notification templates).
    await notifyRequest(tx, "request.escalation_handled.requester", full, [full.requester.email], await getSetting("requests", tx), {
      "actor.name": actor.name,
      "escalation.note": text || "None given",
    });
  });
}

