// Phase 447: the managers above a technician, one step at a time. An escalation goes to the manager
// of whoever holds the request (their Reporting to), and the next one to that manager's own manager.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { LEAVE_ONLY } from "./leave-delegation";

type Tx = Prisma.TransactionClient | typeof db;

export type ChainPerson = { id: string; name: string; email: string };

/** Nobody has this many managers above them: a guard beside the check for a circle. */
const MAX_STEPS = 25;

/**
 * The next manager above `fromId` who can take a request now: an active technician, not on leave, and
 * not in `skip` (the requester, whoever escalates, those who had it already). A manager who cannot is
 * passed over and their own manager is tried. Null at the top, or when the reporting lines go round
 * in a circle.
 */
export async function nextManager(tx: Tx, fromId: string | null, skip: readonly (string | null | undefined)[], now = new Date()): Promise<ChainPerson | null> {
  if (!fromId) return null;
  const seen = new Set([fromId]);
  let id = (await tx.user.findUnique({ where: { id: fromId }, select: { reportingToId: true } }))?.reportingToId ?? null;
  for (let step = 0; id && !seen.has(id) && step < MAX_STEPS; step++) {
    seen.add(id);
    const m = await tx.user.findUnique({ where: { id }, select: { id: true, name: true, email: true, isActive: true, userType: true, reportingToId: true } });
    if (!m) return null;
    if (m.isActive && m.userType === "TECHNICIAN" && !skip.includes(m.id)) {
      const away = await tx.technicianUnavailability.findFirst({ where: { userId: m.id, startsAt: { lte: now }, endsAt: { gt: now }, ...LEAVE_ONLY }, select: { id: true } });
      if (!away) return { id: m.id, name: m.name, email: m.email };
    }
    id = m.reportingToId;
  }
  return null;
}

/** Whether the reporting lines above this person come back to them. */
export async function inCircle(tx: Tx, personId: string): Promise<boolean> {
  const seen = new Set<string>();
  let id: string | null = personId;
  while (id && !seen.has(id) && seen.size < MAX_STEPS) {
    seen.add(id);
    const above: { reportingToId: string | null } | null = await tx.user.findUnique({ where: { id }, select: { reportingToId: true } });
    id = above?.reportingToId ?? null;
  }
  return id === personId;
}
