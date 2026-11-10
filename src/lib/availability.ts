// Technician availability, as the reference's "Configure technician availability" decides it:
// set by the technician (their own Available / Unavailable mark), set by the system (leave
// entered for them), or set by the system with the technician able to override it.
// Auto-assign skips unavailable technicians when it considers availability.
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting, type SettingValue } from "@/lib/settings";

export type AvailabilityMode = SettingValue<"requests">["availabilityMode"];

export type Availability = {
  available: boolean;
  /** What decided it: the technician's own mark, leave entered for them, or nothing (available). */
  by: "mark" | "leave" | "default";
  /** The technician may change it themself (not when the system alone decides). */
  canChange: boolean;
  /** Their own mark, when one is set and counts. */
  marked: boolean | null;
};

/** Availability from the mode, the technician's own mark and whether they are on leave now. */
export function availabilityOf(mode: AvailabilityMode, marked: boolean | null, onLeave: boolean): Availability {
  const canChange = mode !== "SYSTEM";
  if (mode !== "SYSTEM" && marked !== null) return { available: marked, by: "mark", canChange, marked };
  if (mode !== "TECHNICIAN" && onLeave) return { available: false, by: "leave", canChange, marked: null };
  return { available: true, by: "default", canChange, marked: null };
}

/** Technicians available at `now` under a mode (for auto-assign), as a User filter. */
export function availableWhere(mode: AvailabilityMode, now: Date): Prisma.UserWhereInput {
  const notOnLeave: Prisma.UserWhereInput = { unavailability: { none: { startsAt: { lte: now }, endsAt: { gt: now } } } };
  if (mode === "SYSTEM") return notOnLeave;
  if (mode === "TECHNICIAN") return { OR: [{ markedAvailable: null }, { markedAvailable: true }] };
  return { OR: [{ markedAvailable: true }, { AND: [{ markedAvailable: null }, notOnLeave] }] };
}

/** A technician's availability right now. */
export async function availabilityFor(userId: string, now = new Date()): Promise<Availability> {
  const [settings, user, leave] = await Promise.all([
    getSetting("requests"),
    db.user.findUnique({ where: { id: userId }, select: { markedAvailable: true } }),
    db.technicianUnavailability.count({ where: { userId, startsAt: { lte: now }, endsAt: { gt: now } } }),
  ]);
  return availabilityOf(settings.availabilityMode, user?.markedAvailable ?? null, leave > 0);
}

export class AvailabilityError extends Error {}

/**
 * A technician marks themself available or unavailable, or ("system") drops their mark so
 * leave decides again. Refused when the system alone decides.
 */
export async function setMyAvailability(userId: string, choice: "available" | "unavailable" | "system") {
  const { availabilityMode } = await getSetting("requests");
  if (availabilityMode === "SYSTEM") throw new AvailabilityError("Availability is set by the system.");
  const markedAvailable = choice === "system" ? null : choice === "available";
  const done = await db.user.updateMany({ where: { id: userId, userType: "TECHNICIAN", isActive: true }, data: { markedAvailable } });
  if (!done.count) throw new AvailabilityError("Only active technicians have an availability.");
  await audit({ actorId: userId, action: "update", entityType: "User", entityId: userId, changes: { markedAvailable } });
}
