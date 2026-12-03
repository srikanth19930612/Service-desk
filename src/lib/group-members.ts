// Phase 279: technician group membership is edited from two forms. The group's form lists only
// active technicians and a technician's form only active groups, and both saves replaced every
// membership with the boxes ticked. So a member who had been switched off (or turned into a
// requester), or a group switched off, lost the membership the form never showed the next time
// anyone saved, unasked. The saves now replace only what the form drew and keep the rest.
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

/**
 * What a list should hold after a save: what was ticked, and the stored entries the form never drew,
 * except those the person asked to remove (Phase 310: the forms name the entries they keep, each with
 * a Remove box). Pure.
 */
export function keepUndrawn(stored: string[], posted: string[], drawn: (id: string) => boolean, removed: readonly string[] = []): string[] {
  return [...new Set([...posted, ...stored.filter((id) => !drawn(id) && !removed.includes(id))])];
}

/** Phase 310: the form field naming kept entries to remove. */
export const REMOVE_KEPT_FIELD = "removeKeptIds";

/** The kept entries a form asked to remove. */
export function removedKept(formData: FormData): string[] {
  return [...new Set(formData.getAll(REMOVE_KEPT_FIELD).map(String).filter(Boolean))];
}

/** Who the group's form lists as members to tick: active technicians. */
export const groupFormMember: Prisma.UserWhereInput = { userType: "TECHNICIAN", isActive: true };

/** Which groups a technician's form lists to tick: active ones. */
export const userFormGroup: Prisma.TechnicianGroupWhereInput = { isActive: true };

/**
 * The group's members after its form is saved: the technicians ticked, and members the form did not
 * list (inactive technicians, people who are no longer technicians). Returns the members kept unseen.
 */
export async function saveGroupMembers(tx: Tx, groupId: string, ticked: string[], removed: readonly string[] = []): Promise<{ members: string[]; unseen: string[] }> {
  const stored = await tx.technicianGroupMember.findMany({ where: { groupId }, select: { userId: true, user: { select: { userType: true, isActive: true } } } });
  const unseen = stored.filter((m) => !(m.user.userType === "TECHNICIAN" && m.user.isActive)).map((m) => m.userId);
  const members = keepUndrawn(stored.map((m) => m.userId), ticked, (id) => !unseen.includes(id), removed);
  await tx.technicianGroupMember.deleteMany({ where: { groupId, userId: { notIn: members } } });
  await tx.technicianGroupMember.createMany({ data: members.map((userId) => ({ groupId, userId })), skipDuplicates: true });
  return { members, unseen };
}

/** Phase 283: who a user group's form lists to pick: active people. */
export const userGroupFormMember: Prisma.UserWhereInput = { isActive: true };

/**
 * Phase 283: a user group's members after its form is saved: the active people picked, and members
 * the form did not list (people switched off since) kept.
 */
export async function saveUserGroupMembers(tx: Tx, groupId: string, picked: string[], removed: readonly string[] = []): Promise<string[]> {
  const stored = await tx.userGroupMember.findMany({ where: { groupId }, select: { userId: true, user: { select: { isActive: true } } } });
  const unseen = stored.filter((m) => !m.user.isActive).map((m) => m.userId);
  const members = keepUndrawn(stored.map((m) => m.userId), picked, (id) => !unseen.includes(id), removed);
  await tx.userGroupMember.deleteMany({ where: { groupId, userId: { notIn: members } } });
  await tx.userGroupMember.createMany({ data: members.map((userId) => ({ groupId, userId })), skipDuplicates: true });
  return members;
}

/** Phase 283: who a purchase approval level's form lists to tick: active technicians whose role may approve purchases. */
export const levelFormApprover: Prisma.UserWhereInput = {
  isActive: true,
  userType: "TECHNICIAN",
  roles: { some: { role: { permissions: { some: { module: "purchases", action: "approve" } } } } },
};

/**
 * Phase 283: a purchase approval level's approvers after its form is saved: the listed approvers
 * ticked (active technicians only), and stored approvers the form did not list (switched off, or
 * whose role no longer approves purchases) kept. Dropping them could leave the level with nobody
 * named, which means anyone who may approve purchases decides it.
 */
export async function levelApproversAfterSave(tx: Pick<Tx, "user">, stored: string[], ticked: string[], removed: readonly string[] = []): Promise<string[]> {
  const [valid, listed] = await Promise.all([
    ticked.length ? tx.user.findMany({ where: { id: { in: ticked }, isActive: true, userType: "TECHNICIAN" }, select: { id: true } }) : [],
    stored.length ? tx.user.findMany({ where: { AND: [levelFormApprover, { id: { in: stored } }] }, select: { id: true } }) : [],
  ]);
  const shown = new Set(listed.map((u) => u.id));
  // Phase 310: removing every named approver leaves the level open to anyone who may approve purchases,
  // as leaving every box unticked does; the form says so beside the Remove boxes.
  return keepUndrawn(stored, valid.map((u) => u.id), (id) => shown.has(id), removed);
}

/**
 * A technician's groups after their form is saved: the active groups ticked, and memberships of
 * groups the form did not list (inactive ones).
 */
export async function saveUserGroups(tx: Tx, userId: string, ticked: string[], removed: readonly string[] = []): Promise<string[]> {
  const stored = await tx.technicianGroupMember.findMany({ where: { userId }, select: { groupId: true, group: { select: { isActive: true } } } });
  const unseen = stored.filter((m) => !m.group.isActive).map((m) => m.groupId);
  // Phase 311: a switched-off group ticked Remove on the person's form goes.
  const groups = keepUndrawn(stored.map((m) => m.groupId), ticked, (id) => !unseen.includes(id), removed);
  await tx.technicianGroupMember.deleteMany({ where: { userId, groupId: { notIn: groups } } });
  await tx.technicianGroupMember.createMany({ data: groups.map((groupId) => ({ userId, groupId })), skipDuplicates: true });
  return groups;
}
