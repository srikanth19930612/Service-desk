// Phase 258: the reference's Delegate Request Ownership (Setup > Automation > Delegation): a
// request whose technician is on leave on the date the setting names - the request's created
// date, its due date, or the moment it is assigned - is moved to unassigned. Leave means an
// unavailability with no type or a type that counts as leave (a meeting or "away" does not).
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { basisDate, type LeaveMove } from "./leave-basis";

export { movedHistory } from "./leave-basis";

type Tx = Prisma.TransactionClient | typeof db;

/** Unavailability that counts as leave. */
export const LEAVE_ONLY: Prisma.TechnicianUnavailabilityWhereInput = { OR: [{ typeId: null }, { type: { isLeave: true } }] };

/**
 * Whether a request given to `technicianId` moves to unassigned under the Delegation settings,
 * and why; null when it stays with them.
 */
export async function leaveMove(tx: Tx, technicianId: string | null, dates: { createdAt: Date; dueAt: Date | null; at: Date }): Promise<LeaveMove | null> {
  if (!technicianId) return null;
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled || rules.requestOwnership !== "unassign") return null;
  const date = basisDate(rules.requestBasedOn, dates);
  if (!date) return null;
  const leave = await tx.technicianUnavailability.findFirst({
    where: { userId: technicianId, startsAt: { lte: date }, endsAt: { gt: date }, ...LEAVE_ONLY },
    select: { user: { select: { name: true } } },
  });
  return leave ? { technicianId, name: leave.user.name, basis: rules.requestBasedOn, date } : null;
}
