// Phase 258: the reference's Delegate Request Ownership (Setup > Automation > Delegation): a
// request whose technician is on leave on the date the setting names - the request's created
// date, its due date, or the moment it is assigned - is moved to unassigned. Leave means an
// unavailability with no type or a type that counts as leave (a meeting or "away" does not).
// Phase 259: a backup technician set for that technician over that date (the reference's
// user-specific delegation) takes it instead, whatever the global choice; one hop only.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { basisDate, type LeaveMove } from "./leave-basis";

export { movedHistory } from "./leave-basis";

type Tx = Prisma.TransactionClient | typeof db;

/** Unavailability that counts as leave. */
export const LEAVE_ONLY: Prisma.TechnicianUnavailabilityWhereInput = { OR: [{ typeId: null }, { type: { isLeave: true } }] };

/** A backup who can take requests: an active technician who can sign in and is not anonymized. */
export const ABLE_BACKUP: Prisma.UserWhereInput = { isActive: true, loginEnabled: true, anonymizedAt: null, userType: "TECHNICIAN" };

/**
 * Where a request given to `technicianId` goes under the Delegation settings, and why; null when
 * it stays with them. A backup covering the date comes first; then, when the settings say so,
 * unassigned while they are on leave.
 */
export async function leaveMove(tx: Tx, technicianId: string | null, dates: { createdAt: Date; dueAt: Date | null; at: Date }): Promise<LeaveMove | null> {
  if (!technicianId) return null;
  const rules = await getSetting("delegation", tx);
  if (!rules.enabled) return null;
  const date = basisDate(rules.requestBasedOn, dates);
  if (!date) return null;
  const covering = { startsAt: { lte: date }, endsAt: { gt: date } };
  const backup = await tx.requestDelegation.findFirst({
    where: { technicianId, ...covering, backup: ABLE_BACKUP },
    select: { backupId: true, backup: { select: { name: true } }, technician: { select: { name: true } } },
  });
  if (backup) return { technicianId, name: backup.technician.name, basis: rules.requestBasedOn, date, toId: backup.backupId, toName: backup.backup.name };
  if (rules.requestOwnership !== "unassign") return null;
  const leave = await tx.technicianUnavailability.findFirst({ where: { userId: technicianId, ...covering, ...LEAVE_ONLY }, select: { user: { select: { name: true } } } });
  return leave ? { technicianId, name: leave.user.name, basis: rules.requestBasedOn, date, toId: null, toName: null } : null;
}
