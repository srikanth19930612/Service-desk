// Requester portal helpers: who the requester is, which templates they may use,
// and which of their requests they may see.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isVisibleTo, parseVisibility } from "@/lib/requests/catalog";

export async function loadPortalProfile(userId: string) {
  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { id: true, name: true, email: true, siteId: true, departmentId: true, reportingToId: true, userGroups: { select: { groupId: true } } },
  });
  return { ...user, userGroupIds: user.userGroups.map((g) => g.groupId) };
}
export type PortalProfile = Awaited<ReturnType<typeof loadPortalProfile>>;

/** Active templates offered in the portal that this requester may use. */
export async function visibleTemplates(profile: PortalProfile) {
  const templates = await db.requestTemplate.findMany({
    where: { isActive: true, showToRequester: true },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    include: { serviceCategory: true },
  });
  return templates.filter((t) => isVisibleTo(parseVisibility(t.visibility), profile));
}

/** Requests shown to a requester in the portal: their own and ones they raised for a colleague. */
export function portalRequestWhere(userId: string): Prisma.RequestWhereInput {
  return { isDeleted: false, OR: [{ requesterId: userId }, { createdById: userId }] };
}

/** Conversation entries a requester may see (no internal notes). */
export const PUBLIC_COMMENTS: Prisma.RequestCommentWhereInput = {
  OR: [{ kind: { in: ["REPLY", "REQUESTER_MESSAGE"] } }, { kind: "NOTE", isPublic: true }],
};

/** Requester-friendly status wording. */
export function portalStatus(status: { name: string; systemKey: string | null; statusType: string; stopTimer: boolean }) {
  if (status.systemKey === "resolved") return "Resolved: please confirm";
  if (status.statusType === "COMPLETED") return status.name;
  if (status.stopTimer) return "Waiting";
  return status.name;
}
