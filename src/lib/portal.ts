// Requester portal helpers: who the requester is, which templates they may use,
// and which of their requests they may see.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { isVisibleTo, parseVisibility } from "@/lib/requests/catalog";
import { getSetting } from "@/lib/settings";

/** "Label | URL" lines from the portal settings; only web links and same-site paths are kept. */
export function parseLinks(text: string): { label: string; href: string }[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.split("|"))
    .filter((parts) => parts.length >= 2)
    .map(([label, ...rest]) => ({ label: label.trim().slice(0, 60), href: rest.join("|").trim() }))
    .filter((l) => l.label && /^(https?:\/\/|\/(?!\/))/.test(l.href))
    .slice(0, 10);
}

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
  const { hideDefaultTemplate } = await getSetting("portal");
  const templates = await db.requestTemplate.findMany({
    where: { isActive: true, showToRequester: true, ...(hideDefaultTemplate ? { isDefault: false } : {}) },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    include: { serviceCategory: true },
  });
  return templates.filter((t) => isVisibleTo(parseVisibility(t.visibility), profile));
}

/**
 * A requester's own requests: raised by them or for them. Replying, closing and cancelling
 * are limited to these.
 */
export function portalRequestWhere(userId: string): Prisma.RequestWhereInput {
  return { isDeleted: false, OR: [{ requesterId: userId }, { createdById: userId }] };
}

/**
 * Requests a requester may read: their own, plus their department's when the portal setting
 * allows it. The portal list, detail page and attachment downloads all use this, so they always
 * agree.
 */
export async function portalVisibleWhere(userId: string): Promise<Prisma.RequestWhereInput> {
  const [portal, user] = await Promise.all([
    getSetting("portal"),
    db.user.findUnique({ where: { id: userId }, select: { departmentId: true, seesReporteeRequests: true, directReports: { select: { id: true } } } }),
  ]);
  // Requests shared with the person are readable too (acting on them stays with the requester).
  const readable: Prisma.RequestWhereInput[] = [{ requesterId: userId }, { createdById: userId }, { shares: { some: { userId } } }];
  // A manager allowed to see their direct reports' requests reads those as well.
  if (user?.seesReporteeRequests && user.directReports.length) readable.push({ requesterId: { in: user.directReports.map((r) => r.id) } });
  if (portal.showDepartmentRequests && user?.departmentId) readable.push({ departmentId: user.departmentId });
  return { isDeleted: false, OR: readable };
}

/** The department's requests that are not the requester's own (for the Department tab), or null when off. */
export async function departmentOnlyWhere(userId: string): Promise<Prisma.RequestWhereInput | null> {
  const [portal, user] = await Promise.all([getSetting("portal"), db.user.findUnique({ where: { id: userId }, select: { departmentId: true } })]);
  if (!portal.showDepartmentRequests || !user?.departmentId) return null;
  return { isDeleted: false, departmentId: user.departmentId, NOT: { OR: [{ requesterId: userId }, { createdById: userId }] } };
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

/** Active people in a requester's department, site or the whole organisation (not themself). */
export function peopleInScope(profile: { id: string; departmentId: string | null; siteId: string | null }, scope: "department" | "site" | "all"): Prisma.UserWhereInput | null {
  if (scope === "department" && !profile.departmentId) return null;
  if (scope === "site" && !profile.siteId) return null;
  return {
    isActive: true,
    NOT: { id: profile.id },
    ...(scope === "department" ? { departmentId: profile.departmentId } : scope === "site" ? { siteId: profile.siteId } : {}),
  };
}

/** Whether requesters may edit the subject and description of this kind of request. Pure. */
export const mayEditOwn = (setting: "none" | "incident" | "service" | "both", kind: "INCIDENT" | "SERVICE_REQUEST") =>
  setting === "both" || (setting === "incident" && kind === "INCIDENT") || (setting === "service" && kind === "SERVICE_REQUEST");
