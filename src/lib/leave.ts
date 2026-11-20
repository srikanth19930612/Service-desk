// Technician unavailability (leave). Admins enter it for anyone; technicians enter and remove
// their own. Auto-assign and the availability chart read it.
import * as z from "zod";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { fromLocalInput } from "@/lib/local-time";
import { recordHistory } from "@/lib/requests/history";
import { movedHistory } from "@/lib/requests/leave-delegation";
import { SYSTEM_ACTOR, updateRequest } from "@/lib/requests/service";
import { getSetting } from "@/lib/settings";

const localDateIn = (zone?: string) => z
  .string()
  .min(1, { error: "Required." })
  .transform((v, ctx) => {
    const d = fromLocalInput(v, zone);
    if (Number.isNaN(d.getTime())) {
      ctx.addIssue({ code: "custom", message: "Pick a date and time." });
      return z.NEVER;
    }
    return d;
  });

/** The leave form's fields, reading the times in `zone` (the person's own, else the viewer's). */
export const leaveFields = (zone?: string) => z
  .object({
    startsAt: localDateIn(zone),
    endsAt: localDateIn(zone),
    typeId: z
      .string()
      .optional()
      .transform((v) => v || null),
    reason: z
      .string()
      .trim()
      .max(200)
      .optional()
      .transform((v) => v || null),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], error: "Must be after the start." })
  .refine((v) => v.endsAt.getTime() - v.startsAt.getTime() <= 366 * 86_400_000, { path: ["endsAt"], error: "A year at most." });
export type LeaveInput = z.infer<typeof LeaveFields>;

/** The fields in the viewer's zone. */
export const LeaveFields = leaveFields();

/**
 * Form defaults for a whole day of leave from the availability chart's "Mark unavailability"
 * (?date=yyyy-mm-dd): midnight to midnight, in the datetime-local inputs' format.
 */
export function leaveDayDefaults(date: unknown): { startsAt: string; endsAt: string } | null {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) return null;
  const next = new Date(d.getTime() + 86_400_000).toISOString().slice(0, 10);
  return { startsAt: `${date}T00:00`, endsAt: `${next}T00:00` };
}

export class LeaveError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export async function addLeaveFor(userId: string, input: LeaveInput, actorId: string) {
  const [person, type] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { isActive: true, userType: true } }),
    input.typeId ? db.unavailabilityType.findUnique({ where: { id: input.typeId }, select: { isActive: true } }) : null,
  ]);
  if (!person?.isActive || person.userType !== "TECHNICIAN") throw new LeaveError("Choose an active technician.", { userId: ["Choose an active technician."] });
  if (input.typeId && !type?.isActive) throw new LeaveError("Choose an active type.", { typeId: ["Choose an active type."] });
  const row = await db.technicianUnavailability.create({ data: { userId, ...input, createdById: actorId } });
  await audit({ actorId, action: "create", entityType: "TechnicianUnavailability", entityId: row.id, changes: { userId, ...input } });
  await moveRequestsForLeave(row);
  return row;
}

/**
 * Phase 258: leave entered moves the technician's open requests whose created or due date (as the
 * Delegation settings say) falls inside it to unassigned, one by one through the request service so
 * history, SLA and notices follow. Assignment time moves nothing here: it applies when assigning.
 * Removing leave hands nothing back.
 */
async function moveRequestsForLeave(leave: { userId: string; startsAt: Date; endsAt: Date; typeId: string | null }) {
  const rules = await getSetting("delegation");
  if (!rules.enabled || rules.requestOwnership !== "unassign" || rules.requestBasedOn === "assignment") return 0;
  if (leave.typeId && !(await db.unavailabilityType.findFirst({ where: { id: leave.typeId, isLeave: true }, select: { id: true } }))) return 0;
  const name = (await db.user.findUnique({ where: { id: leave.userId }, select: { name: true } }))?.name ?? "The technician";
  const inside = { gte: leave.startsAt, lt: leave.endsAt };
  let moved = 0;
  for (let after = ""; ; ) {
    const page = await db.request.findMany({
      where: {
        id: { gt: after },
        technicianId: leave.userId,
        isDeleted: false,
        archivedAt: null,
        status: { statusType: { not: "COMPLETED" } },
        ...(rules.requestBasedOn === "created" ? { createdAt: inside } : { resolutionDueAt: inside }),
      },
      select: { id: true, createdAt: true, resolutionDueAt: true },
      orderBy: { id: "asc" },
      take: 100,
    });
    for (const r of page) {
      const date = rules.requestBasedOn === "created" ? r.createdAt : r.resolutionDueAt!;
      await db.$transaction(async (tx) => {
        await updateRequest(r.id, { technicianId: null }, SYSTEM_ACTOR, { tx, freeMove: true });
        await recordHistory(tx, r.id, SYSTEM_ACTOR, "request.delegated", movedHistory({ technicianId: leave.userId, name, basis: rules.requestBasedOn, date }));
      });
      moved++;
    }
    if (page.length < 100) break;
    after = page[page.length - 1].id;
  }
  return moved;
}

/** Removes an entry. With `ownerId`, only that technician's own entries can be removed. */
export async function removeLeave(id: string, actorId: string, ownerId?: string) {
  const done = await db.technicianUnavailability.deleteMany({ where: { id, ...(ownerId ? { userId: ownerId } : {}) } });
  if (!done.count) throw new LeaveError("That entry is not yours to remove.");
  await audit({ actorId, action: "delete", entityType: "TechnicianUnavailability", entityId: id });
}
