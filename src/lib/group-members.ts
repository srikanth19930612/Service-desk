// Phase 279: technician group membership is edited from two forms. The group's form lists only
// active technicians and a technician's form only active groups, and both saves replaced every
// membership with the boxes ticked. So a member who had been switched off (or turned into a
// requester), or a group switched off, lost the membership the form never showed the next time
// anyone saved, unasked. The saves now replace only what the form drew and keep the rest.
import type { Prisma } from "@/generated/prisma/client";

type Tx = Prisma.TransactionClient;

/** What a list should hold after a save: what was ticked, and the stored entries the form never drew. Pure. */
export function keepUndrawn(stored: string[], posted: string[], drawn: (id: string) => boolean): string[] {
  return [...new Set([...posted, ...stored.filter((id) => !drawn(id))])];
}

/** Who the group's form lists as members to tick: active technicians. */
export const groupFormMember: Prisma.UserWhereInput = { userType: "TECHNICIAN", isActive: true };

/** Which groups a technician's form lists to tick: active ones. */
export const userFormGroup: Prisma.TechnicianGroupWhereInput = { isActive: true };

/**
 * The group's members after its form is saved: the technicians ticked, and members the form did not
 * list (inactive technicians, people who are no longer technicians). Returns the members kept unseen.
 */
export async function saveGroupMembers(tx: Tx, groupId: string, ticked: string[]): Promise<{ members: string[]; unseen: string[] }> {
  const stored = await tx.technicianGroupMember.findMany({ where: { groupId }, select: { userId: true, user: { select: { userType: true, isActive: true } } } });
  const unseen = stored.filter((m) => !(m.user.userType === "TECHNICIAN" && m.user.isActive)).map((m) => m.userId);
  const members = keepUndrawn(stored.map((m) => m.userId), ticked, (id) => !unseen.includes(id));
  await tx.technicianGroupMember.deleteMany({ where: { groupId, userId: { notIn: members } } });
  await tx.technicianGroupMember.createMany({ data: members.map((userId) => ({ groupId, userId })), skipDuplicates: true });
  return { members, unseen };
}

/**
 * A technician's groups after their form is saved: the active groups ticked, and memberships of
 * groups the form did not list (inactive ones).
 */
export async function saveUserGroups(tx: Tx, userId: string, ticked: string[]): Promise<string[]> {
  const stored = await tx.technicianGroupMember.findMany({ where: { userId }, select: { groupId: true, group: { select: { isActive: true } } } });
  const unseen = stored.filter((m) => !m.group.isActive).map((m) => m.groupId);
  const groups = keepUndrawn(stored.map((m) => m.groupId), ticked, (id) => !unseen.includes(id));
  await tx.technicianGroupMember.deleteMany({ where: { userId, groupId: { notIn: groups } } });
  await tx.technicianGroupMember.createMany({ data: groups.map((groupId) => ({ userId, groupId })), skipDuplicates: true });
  return groups;
}
