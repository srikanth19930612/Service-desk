// A release's own downtimes (the reference's Planning > Downtime): kept with the CIs' downtimes,
// so each CI involved shows them on its Downtimes tab (origin "Release", read-only there). The
// CIs are picked among the release's own; a release downtime may name none. Edited only from the
// release, by the people who may edit its Planning stage.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { tellDowntime } from "@/lib/cmdb/downtimes";
import { db } from "@/lib/db";
import { keepUndrawn } from "@/lib/group-members";
import { recordWork } from "@/lib/work/items";
import { ReleaseError, type ReleaseActor } from "./service";

type Tx = Prisma.TransactionClient;

export const ReleaseDowntimeSchema = z
  .object({
    description: z.string().trim().min(1, { error: "Say what the downtime is for." }).max(2000),
    typeId: z.string().min(1).nullish(),
    scheduledStart: z.coerce.date({ error: "Enter the scheduled start." }),
    scheduledEnd: z.coerce.date({ error: "Enter the scheduled end." }),
    /** Among the release's CIs; none is allowed. */
    ciIds: z.array(z.string().min(1)).max(50, { error: "At most 50 CIs." }).default([]),
    /** The reference's "Services affected", as text (Phase 136). */
    servicesAffected: z.string().trim().max(2000).nullish(),
    /** Among the release's changes (Phase 136). */
    changeIds: z.array(z.string().min(1)).max(50, { error: "At most 50 changes." }).default([]),
  })
  .refine((d) => d.scheduledEnd > d.scheduledStart, { path: ["scheduledEnd"], error: "The end is before the start." });
export type ReleaseDowntimeInput = z.input<typeof ReleaseDowntimeSchema>;

const FULL = { type: { select: { name: true } }, cis: { include: { ci: { select: { id: true, name: true, isDeleted: true, ownerId: true, managedById: true } } } } } as const;
const ciAudit = (tx: Tx, ciId: string, actor: ReleaseActor, action: string, detail: string) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Ci", entityId: ciId, changes: { detail } } });

/**
 * Adds (downtimeId null) or changes one of the release's downtimes. Phase 282: `changesWithin` is
 * the changes the form could show the person (their view scope; null for none). An associated change
 * the form did not show (outside that scope, or in the trash) stays associated whatever was posted.
 */
export async function saveReleaseDowntime(releaseId: string, downtimeId: string | null, input: ReleaseDowntimeInput, actor: ReleaseActor, options: { changesWithin?: Prisma.ChangeWhereInput | null } = {}) {
  const r = ReleaseDowntimeSchema.safeParse(input);
  if (!r.success) throw new ReleaseError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  const { ciIds: wanted, changeIds: wantedChanges, servicesAffected, ...rest } = r.data;
  const data = { ...rest, servicesAffected: servicesAffected || null };
  return db.$transaction(async (tx) => {
    const release = await tx.release.findUnique({
      where: { id: releaseId },
      select: { isDeleted: true, ciLinks: { select: { ciId: true, ci: { select: { isDeleted: true } } } }, changes: { select: { changeId: true, change: { select: { isDeleted: true } } } } },
    });
    if (!release || release.isDeleted) throw new ReleaseError("That release no longer exists.");
    const ciIds = [...new Set(wanted)];
    const own = new Set(release.ciLinks.filter((l) => !l.ci.isDeleted).map((l) => l.ciId));
    const changeIds = [...new Set(wantedChanges)];
    const ownChanges = new Set(release.changes.filter((l) => !l.change.isDeleted).map((l) => l.changeId));
    if (changeIds.some((id) => !ownChanges.has(id))) throw new ReleaseError("Check the highlighted fields.", { changeIds: ["Pick changes of this release."] });
    // Phase 315: the type a downtime already has may stay once switched off (as on a change's, Phase
    // 295); a new pick must be active.
    if (data.typeId && !(await tx.downtimeType.findFirst({ where: { id: data.typeId, OR: [{ isActive: true }, ...(downtimeId ? [{ ciDowntimes: { some: { id: downtimeId } } }] : [])] }, select: { id: true } }))) {
      throw new ReleaseError("Check the highlighted fields.", { typeId: ["Choose an active downtime type."] });
    }
    let moved = true;
    let had: string[] = [];
    if (downtimeId) {
      const current = await tx.ciDowntime.findFirst({ where: { id: downtimeId, releaseId } });
      if (!current) throw new ReleaseError("That downtime no longer exists.");
      moved = current.scheduledStart.getTime() !== data.scheduledStart.getTime() || current.scheduledEnd.getTime() !== data.scheduledEnd.getTime();
      had = (await tx.ciDowntimeCi.findMany({ where: { downtimeId }, select: { ciId: true } })).map((l) => l.ciId);
    }
    // Phase 315: a CI the downtime already covers may stay though it is no longer the release's or is in
    // the trash (the form offers it, marked); a new pick must be one of the release's live CIs.
    if (ciIds.some((id) => !own.has(id) && !had.includes(id))) throw new ReleaseError("Check the highlighted fields.", { ciIds: ["Pick CIs of this release."] });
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
      : await tx.ciDowntime.create({ data: { ...data, typeId: data.typeId ?? null, releaseId, createdById: actor.id, cis: { create: ciIds.map((ciId) => ({ ciId })) } }, include: FULL });
    // The associated changes are what the form sent, and (Phase 282) those it did not show.
    const stored = downtimeId ? (await tx.ciDowntimeChange.findMany({ where: { downtimeId }, select: { changeId: true } })).map((l) => l.changeId) : [];
    const shown = new Set(
      options.changesWithin === undefined
        ? stored
        : options.changesWithin === null || !stored.length
          ? []
          : (await tx.change.findMany({ where: { AND: [options.changesWithin, { id: { in: stored.filter((id) => ownChanges.has(id)) }, isDeleted: false }] }, select: { id: true } })).map((c) => c.id),
    );
    const associated = keepUndrawn(stored, changeIds, (id) => shown.has(id));
    await tx.ciDowntimeChange.deleteMany({ where: { downtimeId: d.id, changeId: { notIn: associated } } });
    if (associated.length) await tx.ciDowntimeChange.createMany({ data: associated.map((changeId) => ({ downtimeId: d.id, changeId })), skipDuplicates: true });
    for (const id of ciIds) await ciAudit(tx, id, actor, had.includes(id) ? "ci.downtime_updated" : "ci.downtime_added", data.description);
    await recordWork(tx, { kind: "release", id: releaseId }, actor, downtimeId ? "release.downtime_updated" : "release.downtime_added", { detail: data.description });
    // The CIs' owners and managers hear of it as of any downtime (Notification rules > CMDB).
    if (moved && ciIds.length) await tellDowntime(tx, "ci.downtime.scheduled", d, actor);
    return d;
  });
}

/** Removes one of the release's downtimes, from every CI it covered. */
export async function deleteReleaseDowntime(releaseId: string, downtimeId: string, actor: ReleaseActor) {
  await db.$transaction(async (tx) => {
    const d = await tx.ciDowntime.findFirst({ where: { id: downtimeId, releaseId }, include: { cis: { select: { ciId: true } } } });
    if (!d) throw new ReleaseError("That downtime no longer exists.");
    await tx.ciDowntime.delete({ where: { id: d.id } });
    for (const l of d.cis) await ciAudit(tx, l.ciId, actor, "ci.downtime_deleted", d.description);
    await recordWork(tx, { kind: "release", id: releaseId }, actor, "release.downtime_deleted", { detail: d.description });
  });
}
