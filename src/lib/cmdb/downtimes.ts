// CI downtimes (the CI's Downtimes tab): planned outages with a type, a scheduled window and
// the actual one. Downtimes planned on a change stay on the change; the CI tab shows both.
//
// The rules of Setup > Notification rules > CMDB: a downtime scheduled, and its start and end
// coming up (N hours before; one hour when the box is empty: the reference sets no lead time,
// so this one is ours). They go to the technicians picked on the rule and, when the rule picks
// them, the owners ("Owned by") and managers ("Managed by") of the downtime's CIs. Nobody hears
// of their own action; people who are not technicians get no console link.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { notifyEvent } from "@/lib/notify-event";
import { CI_PEOPLE, NOTIFICATION_EVENTS, pickedFor } from "@/lib/requests/notification-events";
import { formatDateTimeFor } from "@/lib/time";
import type { MailPerson } from "@/lib/mail/personal";
import { CmdbError, type CmdbActor } from "./service";

type Tx = Prisma.TransactionClient | typeof db;
const HOUR = 3_600_000;

export const DowntimeSchema = z
  .object({
    description: z.string().trim().min(1, { error: "Say what the downtime is for." }).max(2000),
    typeId: z.string().min(1).nullish(),
    scheduledStart: z.coerce.date({ error: "Enter the scheduled start." }),
    scheduledEnd: z.coerce.date({ error: "Enter the scheduled end." }),
    actualStart: z.coerce.date().nullish(),
    actualEnd: z.coerce.date().nullish(),
    /** The CIs involved (the reference's "CIs Involved"); one downtime for all of them. Left
     * out: this CI for a new downtime, the CIs it already covers for an edit. */
    ciIds: z.array(z.string().min(1)).min(1, { error: "Pick at least one CI." }).max(50, { error: "At most 50 CIs." }).optional(),
  })
  .refine((d) => d.scheduledEnd > d.scheduledStart, { path: ["scheduledEnd"], error: "The end is before the start." })
  .refine((d) => !d.actualStart || !d.actualEnd || d.actualEnd >= d.actualStart, { path: ["actualEnd"], error: "The actual end is before the start." });
export type DowntimeInput = z.input<typeof DowntimeSchema>;

function parse(input: unknown) {
  const r = DowntimeSchema.safeParse(input);
  if (!r.success) throw new CmdbError("Check the highlighted fields.", z.flattenError(r.error).fieldErrors as Record<string, string[]>);
  return r.data;
}

const audit = (tx: Tx, ciId: string, actor: CmdbActor, action: string, detail: string) =>
  tx.auditLog.create({ data: { actorId: actor.id, actorType: actor.type, action, entityType: "Ci", entityId: ciId, changes: { detail } } });

type Full = Prisma.CiDowntimeGetPayload<{ include: { type: { select: { name: true } }; cis: { include: { ci: { select: { id: true; name: true; isDeleted: true; ownerId: true; managedById: true } } } } } }>;
const FULL = { type: { select: { name: true } }, cis: { include: { ci: { select: { id: true, name: true, isDeleted: true, ownerId: true, managedById: true } } } } } as const;

/** Sends one rule for one downtime: picked technicians, and the CIs' owners / managers when picked. */
/** Downtimes that stand: a CI's own, and those of releases not in the trash. */
export const LIVE_DOWNTIME: Prisma.CiDowntimeWhereInput = {
  AND: [
    { OR: [{ releaseId: null }, { release: { isDeleted: false } }] },
    // Phase 207: a change's own downtimes go with a change in the trash too.
    { OR: [{ changeId: null }, { change: { isDeleted: false } }] },
  ],
};

/** Tells the people of a downtime's CIs (also used for a release's downtimes). */
export const tellDowntime = (tx: Tx, event: string, d: Full, actor: { id: string | null; name: string } | null) => tell(tx, event, d, actor);

async function tell(tx: Tx, event: string, d: Full, actor: { id: string | null; name: string } | null) {
  const def = NOTIFICATION_EVENTS.find((e) => e.event === event)!;
  const row = await tx.notificationTemplate.findUnique({ where: { event }, select: { enabled: true, recipients: true } });
  if (!(row ? row.enabled : def.defaultEnabled !== false)) return false;
  const picked = pickedFor(def, row);
  const cis = d.cis.map((x) => x.ci).filter((ci) => !ci.isDeleted);
  const ids = new Set(picked.filter((k) => !(k in CI_PEOPLE)));
  for (const ci of cis) {
    if (picked.includes("ci.owner") && ci.ownerId) ids.add(ci.ownerId);
    if (picked.includes("ci.manager") && ci.managedById) ids.add(ci.managedById);
  }
  if (actor?.id) ids.delete(actor.id);
  const people = await tx.user.findMany({ where: { id: { in: [...ids] }, isActive: true }, select: { email: true, userType: true } });
  const values = (person: MailPerson | null) => ({
    "ci.names": cis.map((c) => c.name).join(", ") || "—",
    "downtime.description": d.description,
    "downtime.type": d.type?.name ?? "—",
    "downtime.start": formatDateTimeFor(person, d.scheduledStart),
    "downtime.end": formatDateTimeFor(person, d.scheduledEnd),
    "actor.name": actor?.name ?? "The system",
  });
  const ciId = cis[0]?.id;
  // Owners and managers who are not technicians get the mail without a console link.
  const technicians = people.filter((p) => p.userType === "TECHNICIAN").map((p) => p.email);
  const others = people.filter((p) => p.userType !== "TECHNICIAN").map((p) => p.email);
  let sent = false;
  if (technicians.length) sent = await notifyEvent(tx, event, values, technicians, { entityType: "CiDowntime", entityId: d.id, link: ciId ? { label: "Open the CI", url: `${appUrl()}/cmdb/${ciId}?tab=downtimes` } : null });
  if (others.length) sent = (await notifyEvent(tx, event, values, others, { entityType: "CiDowntime", entityId: d.id })) || sent;
  return sent;
}

/**
 * Plans a downtime from a CI's tab (new when `downtimeId` is null) for the CIs involved, which
 * the caller has checked the person may change. A new or moved window, or one that now covers
 * more CIs, is "scheduled" again. History goes on every CI added or removed.
 */
export async function saveDowntime(ciId: string, downtimeId: string | null, input: DowntimeInput, actor: CmdbActor) {
  const { ciIds: wanted, ...data } = parse(input);
  return db.$transaction(async (tx) => {
    const ciIds = [...new Set(wanted ?? (downtimeId ? (await tx.ciDowntimeCi.findMany({ where: { downtimeId }, select: { ciId: true } })).map((l) => l.ciId) : [ciId]))];
    const ci = await tx.ci.findUnique({ where: { id: ciId }, select: { id: true, isDeleted: true } });
    if (!ci || ci.isDeleted) throw new CmdbError("That CI no longer exists.");
    if ((await tx.ci.count({ where: { id: { in: ciIds }, isDeleted: false } })) !== ciIds.length) {
      throw new CmdbError("Check the highlighted fields.", { ciIds: ["Pick CIs that still exist."] });
    }
    // Phase 295: the type a downtime already has may stay once switched off; a new pick must be active.
    if (data.typeId && !(await tx.downtimeType.findFirst({ where: { id: data.typeId, OR: [{ isActive: true }, ...(downtimeId ? [{ ciDowntimes: { some: { id: downtimeId } } }] : [])] }, select: { id: true } }))) {
      throw new CmdbError("Check the highlighted fields.", { typeId: ["Choose an active downtime type."] });
    }
    let d: Full;
    let moved = true;
    if (downtimeId) {
      // A release's or (Phase 207) a change's downtime is changed from its record only.
      const current = await tx.ciDowntime.findFirst({ where: { id: downtimeId, releaseId: null, changeId: null, cis: { some: { ciId } } } });
      if (!current) throw new CmdbError("That downtime no longer exists.");
      moved = current.scheduledStart.getTime() !== data.scheduledStart.getTime() || current.scheduledEnd.getTime() !== data.scheduledEnd.getTime();
      const had = (await tx.ciDowntimeCi.findMany({ where: { downtimeId }, select: { ciId: true } })).map((l) => l.ciId);
      const added = ciIds.filter((id) => !had.includes(id));
      const removed = had.filter((id) => !ciIds.includes(id));
      if (removed.length) await tx.ciDowntimeCi.deleteMany({ where: { downtimeId, ciId: { in: removed } } });
      if (added.length) await tx.ciDowntimeCi.createMany({ data: added.map((id) => ({ downtimeId, ciId: id })) });
      d = await tx.ciDowntime.update({ where: { id: downtimeId }, data: { ...data, typeId: data.typeId ?? null }, include: FULL });
      for (const id of ciIds.filter((x) => !added.includes(x))) await audit(tx, id, actor, "ci.downtime_updated", data.description);
      for (const id of added) await audit(tx, id, actor, "ci.downtime_added", data.description);
      for (const id of removed) await audit(tx, id, actor, "ci.downtime_removed", data.description);
      // CIs newly covered: their people hear of the downtime as if it were new.
      if (added.length) moved = true;
    } else {
      d = await tx.ciDowntime.create({ data: { ...data, typeId: data.typeId ?? null, createdById: actor.id, cis: { create: ciIds.map((id) => ({ ciId: id })) } }, include: FULL });
      for (const id of ciIds) await audit(tx, id, actor, "ci.downtime_added", data.description);
    }
    if (moved && !d.actualEnd) await tell(tx, "ci.downtime.scheduled", d, actor);
    return d;
  });
}

export async function deleteDowntime(ciId: string, downtimeId: string, actor: CmdbActor) {
  await db.$transaction(async (tx) => {
    // A release's or (Phase 207) a change's downtime is changed from its record only.
    const d = await tx.ciDowntime.findFirst({ where: { id: downtimeId, releaseId: null, changeId: null, cis: { some: { ciId } } } });
    if (!d) throw new CmdbError("That downtime no longer exists.");
    // One downtime for all its CIs: it goes from each of them.
    const links = await tx.ciDowntimeCi.findMany({ where: { downtimeId: d.id }, select: { ciId: true } });
    await tx.ciDowntime.delete({ where: { id: d.id } });
    for (const l of links) await audit(tx, l.ciId, actor, "ci.downtime_deleted", d.description);
  });
}

const SOON = [
  { event: "ci.downtime.start.soon", field: "scheduledStart", stamp: "startNoticeFor" },
  { event: "ci.downtime.end.soon", field: "scheduledEnd", stamp: "endNoticeFor" },
] as const;

/**
 * The worker's pass (hourly): downtimes not yet over whose scheduled start or end is within the
 * rule's hours. Each notice is stamped with the time it was for, whether or not the rule is on,
 * so switching a rule on later sends no old news; a new time sends it again.
 */
export async function sendDowntimeNotices(now = new Date()) {
  let sent = 0;
  for (const k of SOON) {
    const row = await db.notificationTemplate.findUnique({ where: { event: k.event }, select: { leadDays: true } });
    const hours = row?.leadDays || 1;
    const horizon = new Date(now.getTime() + hours * HOUR);
    const rows = await db.ciDowntime.findMany({ where: { AND: [LIVE_DOWNTIME, { actualEnd: null, [k.field]: { gt: now, lte: horizon } }] }, include: FULL, take: 1000 });
    for (const d of rows) {
      const when = d[k.field];
      if (d[k.stamp]?.getTime() === when.getTime()) continue;
      const claim = await db.ciDowntime.updateMany({ where: { id: d.id, OR: [{ [k.stamp]: null }, { [k.stamp]: { not: when } }] }, data: { [k.stamp]: when } });
      if (claim.count !== 1) continue;
      if (await tell(db, k.event, d, null)) sent++;
    }
  }
  return { sent };
}
