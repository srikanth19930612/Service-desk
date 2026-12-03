// Phase 207: a change's own downtimes (the reference's Planning > Downtime schedule, Add Downtime):
// kept with the CIs' downtimes, so each CI involved shows them on its Downtimes tab (origin
// "Change", read-only there). Description, downtime type, services affected, the CIs involved
// (among the change's own; none is allowed) and the scheduled start and end, as the reference's
// form has them. Edited only from the change, by the people who may edit its Planning stage. The
// change's downtime window on its own form stays as it is.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { tellDowntime } from "@/lib/cmdb/downtimes";
import { db } from "@/lib/db";
import { recordWork } from "@/lib/work/items";
import { ChangeError, type ChangeActor } from "./service";

type Tx = Prisma.TransactionClient;

export const ChangeDowntimeSchema = z
  .object({
    description: z.string().trim().min(1, { error: "Say what the downtime is for." }).max(2000),
    typeId: z.string().min(1).nullish(),
    scheduledStart: z.coerce.date({ error: "Enter the scheduled start." }),
    scheduledEnd: z.coerce.date({ error: "Enter the scheduled end." }),
    /** Among the change's CIs; none is allowed. */
    ciIds: z.array(z.string().min(1)).max(50, { error: "At most 50 CIs." }).default([]),
    /** The reference's "Services affected", as text. */
    servicesAffected: z.string().trim().max(2000).nullish(),
  })
  .refine((d) => d.scheduledEnd > d.scheduledStart, { path: ["scheduledEnd"], error: "The end is before the start." });
export type ChangeDowntimeInput = z.input<typeof ChangeDowntimeSchema>;

const FULL = { type: { select: { name: true } }, cis: { include: { ci: { select: { id: true, name: true, isDeleted: true, ownerId: true, managedById: true } } } } } as const;
const ciAudit = (tx: Tx, ciId: string, actor: ChangeActor, action: string, detail: string) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Ci", entityId: ciId, changes: { detail } } });

/** Adds (downtimeId null) or changes one of the change's own downtimes. */
export async function saveChangeDowntime(changeId: string, downtimeId: string | null, input: ChangeDowntimeInput, actor: ChangeActor) {
  const r = ChangeDowntimeSchema.safeParse(input);
  if (!r.success) throw new ChangeError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const { ciIds: wanted, servicesAffected, ...rest } = r.data;
  const data = { ...rest, servicesAffected: servicesAffected || null };
  return db.$transaction(async (tx) => {
    const change = await tx.change.findUnique({ where: { id: changeId }, select: { isDeleted: true, completedAt: true, ciLinks: { select: { ciId: true, ci: { select: { isDeleted: true } } } } } });
    if (!change || change.isDeleted) throw new ChangeError("That change no longer exists.");
    if (change.completedAt) throw new ChangeError("This change is closed.");
    const ciIds = [...new Set(wanted)];
    const own = new Set(change.ciLinks.filter((l) => !l.ci.isDeleted).map((l) => l.ciId));
    // Phase 295: the type a downtime already has may stay once switched off; a new pick must be active.
    if (data.typeId && !(await tx.downtimeType.findFirst({ where: { id: data.typeId, OR: [{ isActive: true }, ...(downtimeId ? [{ ciDowntimes: { some: { id: downtimeId } } }] : [])] }, select: { id: true } }))) {
      throw new ChangeError("Check the highlighted fields.", { typeId: ["Choose an active downtime type."] });
    }
    let moved = true;
    let had: string[] = [];
    if (downtimeId) {
      const current = await tx.ciDowntime.findFirst({ where: { id: downtimeId, changeId } });
      if (!current) throw new ChangeError("That downtime no longer exists.");
      moved = current.scheduledStart.getTime() !== data.scheduledStart.getTime() || current.scheduledEnd.getTime() !== data.scheduledEnd.getTime();
      had = (await tx.ciDowntimeCi.findMany({ where: { downtimeId }, select: { ciId: true } })).map((l) => l.ciId);
    }
    // Phase 315: a CI the downtime already covers may stay though it is no longer the change's or is in
    // the trash (the form offers it, marked); a new pick must be one of the change's live CIs.
    if (ciIds.some((id) => !own.has(id) && !had.includes(id))) throw new ChangeError("Check the highlighted fields.", { ciIds: ["Pick CIs of this change."] });
    if (downtimeId) {
      const removed = had.filter((id) => !ciIds.includes(id));
      const added = ciIds.filter((id) => !had.includes(id));
      if (removed.length) await tx.ciDowntimeCi.deleteMany({ where: { downtimeId, ciId: { in: removed } } });
      if (added.length) await tx.ciDowntimeCi.createMany({ data: added.map((ciId) => ({ downtimeId, ciId })) });
      for (const id of removed) await ciAudit(tx, id, actor, "ci.downtime_removed", data.description);
      if (added.length) moved = true;
    }
    const d = downtimeId
      ? await tx.ciDowntime.update({ where: { id: downtimeId }, data: { ...data, typeId: data.typeId ?? null }, include: FULL })
      : await tx.ciDowntime.create({ data: { ...data, typeId: data.typeId ?? null, changeId, createdById: actor.id, cis: { create: ciIds.map((ciId) => ({ ciId })) } }, include: FULL });
    for (const id of ciIds) await ciAudit(tx, id, actor, had.includes(id) ? "ci.downtime_updated" : "ci.downtime_added", data.description);
    await recordWork(tx, { kind: "change", id: changeId }, actor, downtimeId ? "change.downtime_updated" : "change.downtime_added", { detail: data.description });
    // The CIs' owners and managers hear of it as of any downtime (Notification rules > CMDB).
    if (moved && ciIds.length) await tellDowntime(tx, "ci.downtime.scheduled", d, actor);
    return d;
  });
}

/** Removes one of the change's own downtimes, from every CI it covered. */
export async function deleteChangeDowntime(changeId: string, downtimeId: string, actor: ChangeActor) {
  await db.$transaction(async (tx) => {
    const change = await tx.change.findUnique({ where: { id: changeId }, select: { isDeleted: true, completedAt: true } });
    if (!change || change.isDeleted) throw new ChangeError("That change no longer exists.");
    if (change.completedAt) throw new ChangeError("This change is closed.");
    const d = await tx.ciDowntime.findFirst({ where: { id: downtimeId, changeId }, include: { cis: { select: { ciId: true } } } });
    if (!d) throw new ChangeError("That downtime no longer exists.");
    await tx.ciDowntime.delete({ where: { id: d.id } });
    for (const l of d.cis) await ciAudit(tx, l.ciId, actor, "ci.downtime_deleted", d.description);
    await recordWork(tx, { kind: "change", id: changeId }, actor, "change.downtime_deleted", { detail: d.description });
  });
}
