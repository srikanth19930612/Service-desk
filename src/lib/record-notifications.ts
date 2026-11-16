// Phase 200: Send notification on changes and releases (the reference's Actions > Send
// Notification). The form posts role keys, related-people groups and typed addresses; who they
// reach is worked out here, on the server, from the record as it is now: active people only, each
// address once. One email goes with To, Cc and Bcc, listed on the record's Conversations tab.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { enqueueEmail } from "@/lib/mail/outbox";
import { LIVE_MILESTONE } from "@/lib/projects/trash";
import { ALL_ROLES, MAX_NOTIFY_RECIPIENTS, NOTIFY_GROUPS, NOUN, parseAddresses, readNotifyPicks, splitRecipients, type NotifyGroupKey, type NotifyKind } from "@/lib/record-notify";
import { recordRoleHolders } from "@/lib/stage-roles";
import { recordWork, WorkError, type WorkActor } from "@/lib/work/items";

type Tx = Prisma.TransactionClient | typeof db;

/** Emails sent by hand from a change or release ("Send notification"). */
export const NOTIFICATION_TYPE: Record<NotifyKind, string> = { change: "ChangeNotification", release: "ReleaseNotification" };
/** The record's automatic emails (status, roles, approvals). */
export const SYSTEM_TYPE: Record<NotifyKind, string> = { change: "Change", release: "Release" };

const MODULE = { change: "CHANGE", release: "RELEASE" } as const;
const ids = (values: (string | null | undefined)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))];

/** The people in one related-people group of the record (user ids; links to records in the trash left out). */
async function groupUserIds(kind: NotifyKind, id: string, key: NotifyGroupKey, tx: Tx): Promise<string[]> {
  if (kind === "release") {
    switch (key) {
      case "groupMembers": {
        const r = await tx.release.findUnique({ where: { id }, select: { group: { select: { members: { select: { userId: true } } } } } });
        return ids(r?.group?.members.map((m) => m.userId) ?? []);
      }
      case "requestRequesters":
      case "requestTechnicians": {
        const links = await tx.requestRelease.findMany({ where: { releaseId: id, kind: "INITIATED", request: { isDeleted: false } }, select: { request: { select: { requesterId: true, technicianId: true } } } });
        return ids(links.map((l) => (key === "requestRequesters" ? l.request.requesterId : l.request.technicianId)));
      }
      case "changeOwners": {
        const links = await tx.releaseChangeLink.findMany({ where: { releaseId: id, change: { isDeleted: false } }, select: { change: { select: { ownerId: true } } } });
        return ids(links.map((l) => l.change.ownerId));
      }
      case "problemTechnicians": {
        const links = await tx.releaseProblemLink.findMany({ where: { releaseId: id, kind: "INITIATED", problem: { isDeleted: false } }, select: { problem: { select: { technicianId: true } } } });
        return ids(links.map((l) => l.problem.technicianId));
      }
      case "projectOwners": {
        const links = await tx.releaseProjectLink.findMany({ where: { releaseId: id, project: { isDeleted: false } }, select: { project: { select: { ownerId: true } } } });
        return ids(links.map((l) => l.project.ownerId));
      }
      case "milestoneOwners": {
        const links = await tx.releaseMilestoneLink.findMany({ where: { releaseId: id, milestone: { ...LIVE_MILESTONE, project: { isDeleted: false } } }, select: { milestone: { select: { ownerId: true } } } });
        return ids(links.map((l) => l.milestone.ownerId));
      }
    }
    return [];
  }
  switch (key) {
    case "groupMembers": {
      const c = await tx.change.findUnique({ where: { id }, select: { group: { select: { members: { select: { userId: true } } } } } });
      return ids(c?.group?.members.map((m) => m.userId) ?? []);
    }
    case "requestRequesters":
    case "requestTechnicians": {
      const links = await tx.changeRequestLink.findMany({ where: { changeId: id, relation: "INITIATED", request: { isDeleted: false } }, select: { request: { select: { requesterId: true, technicianId: true } } } });
      return ids(links.map((l) => (key === "requestRequesters" ? l.request.requesterId : l.request.technicianId)));
    }
    case "problemTechnicians": {
      const links = await tx.changeProblemLink.findMany({ where: { changeId: id, problem: { isDeleted: false } }, select: { problem: { select: { technicianId: true } } } });
      return ids(links.map((l) => l.problem.technicianId));
    }
    case "releaseManagers": {
      const links = await tx.releaseChangeLink.findMany({ where: { changeId: id, release: { isDeleted: false } }, select: { release: { select: { managerId: true } } } });
      return ids(links.map((l) => l.release.managerId));
    }
    case "projectOwners": {
      const links = await tx.projectChange.findMany({ where: { changeId: id, project: { isDeleted: false } }, select: { project: { select: { ownerId: true } } } });
      return ids(links.map((l) => l.project.ownerId));
    }
  }
  return [];
}

async function activePeople(userIds: string[], tx: Tx) {
  if (!userIds.length) return [];
  return tx.user.findMany({ where: { id: { in: userIds }, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true } });
}

/** What the form offers: the record's roles with who holds them, and the related-people groups with how many they reach. */
export async function notifyChoices(kind: NotifyKind, id: string) {
  const roles = (await recordRoleHolders(MODULE[kind], id)) ?? [];
  const people = new Map((await activePeople(ids(roles.flatMap((r) => r.userIds)), db)).map((u) => [u.id, u.name]));
  const groups = await Promise.all(NOTIFY_GROUPS[kind].map(async (g) => ({ key: g.key, label: g.label, count: (await activePeople(await groupUserIds(kind, id, g.key, db), db)).length })));
  return {
    roles: roles.map((r) => ({ key: r.key, label: r.label, people: r.userIds.map((u) => people.get(u)).filter((n): n is string => Boolean(n)) })),
    groups,
  };
}

/** The addresses the ticked roles and groups reach now (active people, each once). */
export async function pickedAddresses(kind: NotifyKind, id: string, picks: { roles: string[]; groups: NotifyGroupKey[] }, tx: Tx = db) {
  const userIds: string[] = [];
  if (picks.roles.length) {
    const roles = (await recordRoleHolders(MODULE[kind], id, tx)) ?? [];
    const all = picks.roles.includes(ALL_ROLES);
    for (const r of roles) if (all || picks.roles.includes(r.key)) userIds.push(...r.userIds);
  }
  for (const g of picks.groups) userIds.push(...(await groupUserIds(kind, id, g, tx)));
  return [...new Set((await activePeople(ids(userIds), tx)).map((u) => u.email.toLowerCase()))];
}

export type RecordNotifyInput = { roles?: unknown; groups?: unknown; to?: unknown; cc?: unknown; bcc?: unknown; subject?: unknown; message?: unknown };

/** Sends the notification and notes it in the record's history. Returns how many people it went to. */
export async function sendRecordNotification(kind: NotifyKind, id: string, input: RecordNotifyInput, actor: WorkActor) {
  const noun = NOUN[kind].lower;
  const fieldErrors: Record<string, string[]> = {};
  const subject = String(input.subject ?? "").trim();
  const message = String(input.message ?? "").trim();
  if (!subject) fieldErrors.subject = ["Enter a subject."];
  else if (subject.length > 250) fieldErrors.subject = ["Keep the subject to 250 characters."];
  if (!message) fieldErrors.message = ["Enter a message."];
  else if (message.length > 20_000) fieldErrors.message = ["Keep the message to 20,000 characters."];
  const typed = { to: parseAddresses(input.to), cc: parseAddresses(input.cc), bcc: parseAddresses(input.bcc) };
  for (const f of ["to", "cc", "bcc"] as const) if (typed[f].bad.length) fieldErrors[f] = [`Not an email address: ${typed[f].bad.slice(0, 3).join(", ")}.`];
  if (Object.keys(fieldErrors).length) throw new WorkError("Check the highlighted fields.", fieldErrors);

  const record = kind === "change" ? await db.change.findUnique({ where: { id }, select: { isDeleted: true } }) : await db.release.findUnique({ where: { id }, select: { isDeleted: true } });
  if (!record) throw new WorkError(`That ${noun} no longer exists.`);
  if (record.isDeleted) throw new WorkError(`This ${noun} is in the trash.`);

  const picks = readNotifyPicks(kind, input.roles, input.groups);
  const picked = await pickedAddresses(kind, id, picks);
  const final = splitRecipients([...picked, ...typed.to.ok], typed.cc.ok, typed.bcc.ok);
  if (!final.to.length) {
    const msg = picks.roles.length || picks.groups.length ? "Nobody is in the roles or groups you ticked. Tick others or type an address for To." : "Choose at least one recipient for To.";
    throw new WorkError(msg, { to: [msg] });
  }
  if (final.total > MAX_NOTIFY_RECIPIENTS) {
    const msg = `A notification goes to at most ${MAX_NOTIFY_RECIPIENTS} people; this one would reach ${final.total}.`;
    throw new WorkError(msg, { to: [msg] });
  }
  await db.$transaction(async (tx) => {
    await enqueueEmail({ to: final.to, cc: final.cc, bcc: final.bcc, subject, text: message, entityType: NOTIFICATION_TYPE[kind], entityId: id }, tx);
    await recordWork(tx, { kind, id }, actor, `${kind}.notified`, { detail: `${subject} (${final.total} ${final.total === 1 ? "recipient" : "recipients"})` });
  });
  return final.total;
}
