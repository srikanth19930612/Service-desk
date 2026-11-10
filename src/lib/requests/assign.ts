// Technician auto-assign within the request's group.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { availableWhere } from "@/lib/availability";
import { getSetting, type SettingValue } from "@/lib/settings";
import { evaluateCriteria, type CriteriaSubject } from "./criteria";

type Tx = Prisma.TransactionClient | typeof db;

/** Picks the next member after `lastId` in a stable order (pure). */
export function nextRoundRobin(memberIds: string[], lastId: string | null): string | null {
  if (memberIds.length === 0) return null;
  const sorted = [...memberIds].sort();
  if (!lastId) return sorted[0];
  const after = sorted.find((id) => id > lastId);
  return after ?? sorted[0];
}

/** Picks the member with the fewest open requests; ties go to the stable order (pure). */
export function leastLoaded(memberIds: string[], openCounts: Map<string, number>): string | null {
  if (memberIds.length === 0) return null;
  return [...memberIds].sort((a, b) => (openCounts.get(a) ?? 0) - (openCounts.get(b) ?? 0) || a.localeCompare(b))[0];
}

/**
 * Chooses a technician for a request in `groupId`, or null when auto-assign does not apply.
 * Updates the group's round-robin cursor when it picks someone.
 */
export async function pickTechnician(
  tx: Tx,
  settings: SettingValue<"autoAssign">,
  event: "create" | "update",
  request: { kind: "INCIDENT" | "SERVICE_REQUEST"; groupId: string | null; technicianId: string | null },
  subject: CriteriaSubject,
  now = new Date(),
): Promise<string | null> {
  if (!settings.enabled || !request.groupId || request.technicianId) return null;
  if (event === "create" ? !settings.onCreate : !settings.onUpdate) return null;
  if (settings.appliesTo === "INCIDENT" && request.kind !== "INCIDENT") return null;
  if (settings.excludeCriteria.conditions.length && evaluateCriteria(settings.excludeCriteria, subject)) return null;

  const members = await tx.technicianGroupMember.findMany({
    where: {
      groupId: request.groupId,
      userId: { notIn: settings.excludeTechnicianIds },
      user: {
        isActive: true,
        userType: "TECHNICIAN",
        ...(settings.considerAvailability ? availableWhere((await getSetting("requests", tx)).availabilityMode, now) : {}),
      },
    },
    select: { userId: true },
  });
  const ids = members.map((m) => m.userId);
  if (ids.length === 0) return null;

  let chosen: string | null;
  if (settings.model === "LOAD_BALANCING") {
    const counts = await tx.request.groupBy({
      by: ["technicianId"],
      where: { technicianId: { in: ids }, isDeleted: false, status: { statusType: "IN_PROGRESS" } },
      _count: { _all: true },
    });
    chosen = leastLoaded(ids, new Map(counts.map((c) => [c.technicianId!, c._count._all])));
  } else {
    const group = await tx.technicianGroup.findUnique({ where: { id: request.groupId }, select: { lastAssignedUserId: true } });
    chosen = nextRoundRobin(ids, group?.lastAssignedUserId ?? null);
  }
  if (chosen) await tx.technicianGroup.update({ where: { id: request.groupId }, data: { lastAssignedUserId: chosen } });
  return chosen;
}
