// Phase 506: which maintenance schedules a person may see or change. Until then the right alone
// counted, at whatever scope: a role for one customer's sites read and suspended every customer's.
// Every page, action and search of schedules goes through this.
import { Prisma } from "@/generated/prisma/client";
import { scopeFor } from "@/lib/permissions";
import type { ScopedUser } from "@/lib/requests/scope";

const siteKey = { path: ["siteId"] };
/** The schedule sets no site for what it raises (changes and tasks never do). */
const NO_SITE: Prisma.MaintenanceScheduleWhereInput = { requestFields: { ...siteKey, equals: Prisma.AnyNull } };

/** Where a schedule's records land: the site it sets, else its requester's, else its group's. */
const atSite = (siteId: string): Prisma.MaintenanceScheduleWhereInput[] => [
  { requestFields: { ...siteKey, equals: siteId } },
  { AND: [NO_SITE, { requester: { siteId } }] },
  { AND: [NO_SITE, { requester: { siteId: null } }, { group: { siteId } }] },
];

/** Prisma filter for the schedules the user may perform `action` on ("view" or "edit"), or null for none at all. */
export function scheduleWhereFor(user: ScopedUser, action: "view" | "edit"): Prisma.MaintenanceScheduleWhereInput | null {
  const own: Prisma.MaintenanceScheduleWhereInput[] = [{ createdById: user.id }, { technicianId: user.id }];
  switch (scopeFor(user.grants, "maintenance", action)) {
    case "ALL":
      return {};
    case "SITE":
      return { OR: [...own, ...user.siteIds.flatMap(atSite)] };
    case "GROUP":
      return { OR: [...own, { groupId: { in: user.groupIds } }] };
    case "OWN":
      return { OR: own };
    default:
      return null;
  }
}

/** The same for one schedule, for its page and what is done to it. */
export function oneScheduleWhere(user: ScopedUser, action: "view" | "edit", id: string): Prisma.MaintenanceScheduleWhereInput | null {
  const where = scheduleWhereFor(user, action);
  return where ? { AND: [where, { id }] } : null;
}