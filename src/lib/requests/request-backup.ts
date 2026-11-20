// Phase 259: the reference's user-specific delegation for requests: a backup technician who takes
// a technician's requests for a period (a stand-in period), set up by the technician (when the
// Delegation settings let technicians) or by an administrator for anyone. It overrides the
// global "move to unassigned" choice, and works even when that is "take no action".
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { ABLE_BACKUP } from "./leave-delegation";
import { moveOpenRequests } from "./leave-sweep";

export class BackupError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export type BackupInput = { backupId: string; startsAt: Date; endsAt: Date; reason: string | null };

/**
 * Sets up a backup technician for `technicianId`, then hands them the open requests already
 * inside the period. `byAdmin` (decided by the server action, never by the form): an administrator
 * setting it for anyone; otherwise the technician themself, which the Delegation settings must allow.
 */
export async function addRequestBackup(technicianId: string, input: BackupInput, actorId: string, byAdmin: boolean) {
  const rules = await getSetting("delegation");
  if (!rules.enabled) throw new BackupError("Delegation is turned off.");
  if (!byAdmin && !rules.technicians) throw new BackupError("Technicians cannot set up delegation.");
  const errors: Record<string, string[]> = {};
  if (!(input.endsAt > input.startsAt)) errors.endsAt = ["Must be after the start."];
  if (input.endsAt.getTime() - input.startsAt.getTime() > 366 * 86_400_000) errors.endsAt = ["A year at most."];
  if (input.backupId === technicianId) errors.backupId = ["Choose someone else."];
  if (Object.keys(errors).length) throw new BackupError("Check the highlighted fields.", errors);
  const tech = await db.user.findFirst({ where: { id: technicianId, userType: "TECHNICIAN", isActive: true }, select: { id: true } });
  if (!tech) throw new BackupError("Choose an active technician.", { technicianId: ["Choose an active technician."] });
  const backup = await db.user.findFirst({ where: { id: input.backupId, ...ABLE_BACKUP }, select: { id: true } });
  if (!backup) throw new BackupError("Choose an active technician who can sign in.", { backupId: ["Choose an active technician who can sign in."] });
  const overlap = await db.requestDelegation.findFirst({ where: { technicianId, startsAt: { lt: input.endsAt }, endsAt: { gt: input.startsAt } }, select: { id: true } });
  if (overlap) throw new BackupError("A backup is already set for part of this period.", { startsAt: ["Overlaps another backup."] });
  const row = await db.requestDelegation.create({ data: { technicianId, ...input, createdById: actorId } });
  await audit({ actorId, action: "create", entityType: "RequestDelegation", entityId: row.id, changes: { technicianId, backupId: input.backupId, startsAt: input.startsAt, endsAt: input.endsAt } });
  const moved = await moveOpenRequests(technicianId, row);
  return { row, moved };
}

/**
 * Ends a backup now (or removes one not started). With `ownerId`, only that technician's own.
 * Works whatever the Delegation settings say; requests already handed over stay with the backup.
 */
export async function endRequestBackup(id: string, actorId: string, ownerId?: string, now = new Date()) {
  const row = await db.requestDelegation.findFirst({ where: { id, ...(ownerId ? { technicianId: ownerId } : {}) } });
  if (!row) throw new BackupError("That backup is not yours.");
  if (row.startsAt > now) await db.requestDelegation.delete({ where: { id } });
  else if (row.endsAt > now) await db.requestDelegation.update({ where: { id }, data: { endsAt: now } });
  await audit({ actorId, action: "delete", entityType: "RequestDelegation", entityId: id });
}

/** Backups that have not ended, newest period first; for one technician or everyone. */
export const currentBackups = (technicianId?: string, now = new Date()) =>
  db.requestDelegation.findMany({
    where: { endsAt: { gt: now }, ...(technicianId ? { technicianId } : {}) },
    orderBy: { startsAt: "asc" },
    include: { technician: { select: { name: true } }, backup: { select: { name: true } } },
  });

/** Technicians who can be picked as backups (for the forms). */
export const backupChoices = () => db.user.findMany({ where: ABLE_BACKUP, orderBy: { name: "asc" }, select: { id: true, name: true } });
