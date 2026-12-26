// Periodic request jobs run by the worker.
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { rcaClosable } from "./rca";
import { isActiveTechnician } from "@/lib/automation/active-values";
import { getSetting } from "@/lib/settings";
import { escalateOnTime } from "./escalations";
import { recordHistory } from "./history";
import { NOTIFY_INCLUDE, notifyRequest } from "./notify";
import { groupAddresses, groupNoticeAddresses, SYSTEM_ACTOR, updateRequest } from "./service";

const running = { statusType: "IN_PROGRESS" as const, stopTimer: false };

/**
 * Marks overdue requests and fires SLA escalations. Every flag / level is set in the same
 * transaction as its notification, so each fires exactly once even with several workers.
 */
export async function checkSlaBreaches(now = new Date()) {
  const settings = await getSetting("requests");
  let flagged = 0;
  let escalated = 0;

  // Overdue flags.
  const responseLate = await db.request.updateMany({
    where: { isDeleted: false, isResponseOverdue: false, firstRespondedAt: null, slaPausedAt: null, responseDueAt: { lt: now }, status: running },
    data: { isResponseOverdue: true },
  });
  const resolutionLate = await db.request.updateMany({
    where: { isDeleted: false, isOverdue: false, slaPausedAt: null, resolutionDueAt: { lt: now }, status: running },
    data: { isOverdue: true },
  });
  flagged = responseLate.count + resolutionLate.count;

  // Escalations. Only requests due within the largest "before due" lead are candidates.
  // They are walked in id-cursor pages, so every candidate is checked on every run.
  const lead = await db.slaEscalation.aggregate({ _min: { offsetMinutes: true } });
  const horizon = new Date(now.getTime() + Math.max(0, -(lead._min.offsetMinutes ?? 0)) * 60_000);
  const PAGE = 200;
  let cursor: string | undefined;
  for (;;) {
    const candidates = await db.request.findMany({
      where: {
        isDeleted: false,
        slaPausedAt: null,
        status: running,
        sla: { escalations: { some: {} } },
        OR: [{ resolutionDueAt: { lte: horizon } }, { firstRespondedAt: null, responseEscalated: false, responseDueAt: { lte: horizon } }],
      },
      include: { sla: { include: { escalations: { orderBy: { level: "asc" } } } } },
      orderBy: { id: "asc" },
      take: PAGE,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (candidates.length === 0) break;
    cursor = candidates[candidates.length - 1].id;
    escalated += await escalateBatch(candidates, now, settings);
    if (candidates.length < PAGE) break;
  }
  return { flagged, escalated };
}

type Candidate = Prisma.RequestGetPayload<{ include: { sla: { include: { escalations: true } } } }>;

async function escalateBatch(candidates: Candidate[], now: Date, settings: Awaited<ReturnType<typeof getSetting<"requests">>>) {
  let escalated = 0;
  for (const r of candidates) {
    if (!r.sla) continue;
    let steppedUp = false;
    for (const esc of r.sla.escalations) {
      const due = esc.kind === "RESPONSE" ? r.responseDueAt : r.resolutionDueAt;
      if (!due || due.getTime() + esc.offsetMinutes * 60_000 > now.getTime()) continue;
      if (esc.kind === "RESPONSE" && (r.firstRespondedAt || r.responseEscalated)) continue;
      if (esc.kind === "RESOLUTION" && esc.level <= r.resolutionEscalationLevel) continue;

      // Phase 447: one manager at a time. A second level due in the same run waits for the next one.
      if (esc.toManager && steppedUp) break;
      const slaName = r.sla.name;

      const fired = await db.$transaction(async (tx) => {
        // Claim the level atomically; another worker may have done it already.
        const claimed = await tx.request.updateMany({
          where:
            esc.kind === "RESPONSE"
              ? { id: r.id, responseEscalated: false }
              : { id: r.id, resolutionEscalationLevel: { lt: esc.level } },
          data: esc.kind === "RESPONSE" ? { responseEscalated: true } : { resolutionEscalationLevel: esc.level },
        });
        if (claimed.count === 0) return false;

        const full = await tx.request.findUniqueOrThrow({ where: { id: r.id }, include: NOTIFY_INCLUDE });
        const to: string[] = [];
        if (esc.notifyTechnician && full.technician) to.push(full.technician.email);
        if (esc.notifyGroup && full.groupId) to.push(...(await groupAddresses(tx, full.groupId)));
        if (esc.notifyUserIds.length) {
          const users = await tx.user.findMany({ where: { id: { in: esc.notifyUserIds }, isActive: true }, select: { email: true } });
          to.push(...users.map((u) => u.email));
        }
        await notifyRequest(tx, esc.kind === "RESPONSE" ? "sla.response.escalation" : "sla.resolution.escalation", full, to, settings, {
          "escalation.level": String(esc.level),
          "actor.name": "System",
        });
        await recordHistory(tx, r.id, SYSTEM_ACTOR, "sla.escalated", { kind: esc.kind, level: esc.level });
        // Phase 298: reassigned only to an active technician (one switched off since is left out).
        if (esc.reassignToId && esc.reassignToId !== full.technicianId && (await isActiveTechnician(tx, esc.reassignToId))) {
          await updateRequest(r.id, { technicianId: esc.reassignToId }, SYSTEM_ACTOR, { tx, reason: `SLA escalation level ${esc.level}` });
        }
        if (esc.toManager) await escalateOnTime(tx, r.id, `The ${esc.kind === "RESPONSE" ? "first response" : "resolution"} is ${esc.offsetMinutes < 0 ? "due soon" : "overdue"} (${slaName}, level ${esc.level}).`);
        return true;
      });
      if (fired) escalated++;
      if (fired && esc.toManager) steppedUp = true;
      if (esc.kind === "RESOLUTION") r.resolutionEscalationLevel = esc.level;
      else r.responseEscalated = true;
    }
  }
  return escalated;
}

/** Closes requests that stayed resolved longer than the configured number of days. */
export async function autoCloseResolved(now = new Date()) {
  const closure = await getSetting("closure");
  if (!closure.autoCloseResolvedAfterDays) return { closed: 0 };
  const [resolved, closed] = await Promise.all([
    db.status.findUnique({ where: { systemKey: "resolved" } }),
    db.status.findUnique({ where: { systemKey: "closed" } }),
  ]);
  if (!resolved || !closed) return { closed: 0 };
  const cutoff = new Date(now.getTime() - closure.autoCloseResolvedAfterDays * 86_400_000);
  const due = await db.request.findMany({
    // Phase 450: those still waiting for their RCA report stay resolved.
    where: { isDeleted: false, statusId: resolved.id, resolvedAt: { lt: cutoff }, ...(await rcaClosable(db)) },
    select: { id: true },
    take: 200,
  });
  let count = 0;
  for (const r of due) {
    try {
      await updateRequest(r.id, { statusId: closed.id }, SYSTEM_ACTOR, { reason: "Closed automatically after being resolved" });
      count++;
    } catch (err) {
      console.error(`[jobs] auto-close failed for ${r.id}`, err);
    }
  }
  return { closed: count };
}

const waited = (minutes: number) => {
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  return [d ? `${d} day${d === 1 ? "" : "s"}` : "", h ? `${h} hour${h === 1 ? "" : "s"}` : "", m || (!d && !h) ? `${m} minute${m === 1 ? "" : "s"}` : ""].filter(Boolean).join(" ");
};

/**
 * Left unpicked: open requests in a group with no technician for longer than the group's
 * wait, when the group asks for the notice. The group's picked technicians hear once per
 * group (moving it to another group re-arms it); the request is marked whether or not the
 * rule is on. The mark is written in SQL, so the request does not look edited.
 */
export async function sendUnpickedNotices(now = new Date()) {
  // Columns hold UTC without a zone: compare with a UTC wall time, whatever the session's zone.
  const utc = now.toISOString().slice(0, 23).replace("T", " ");
  const due = await db.$queryRaw<{ id: string; groupId: string; waited: number }[]>`
    SELECT r.id, r."groupId", FLOOR(EXTRACT(EPOCH FROM (${utc}::timestamp - COALESCE(r."groupSince", r."createdAt"))) / 60)::int AS waited FROM "Request" r
    JOIN "TechnicianGroup" g ON g.id = r."groupId"
    JOIN "Status" s ON s.id = r."statusId"
    WHERE g."notifyUnpicked" AND g."isActive" AND r."technicianId" IS NULL
      AND s."statusType" <> 'COMPLETED' AND NOT r."isDeleted" AND r."archivedAt" IS NULL AND r."editorWaitingSince" IS NULL
      AND COALESCE(r."groupSince", r."createdAt") <= ${utc}::timestamp - g."unpickedAfterMinutes" * INTERVAL '1 minute'
      AND r."unpickedNotifiedFor" IS DISTINCT FROM r."groupId"
    ORDER BY r."createdAt"
    LIMIT 500`;
  const settings = await getSetting("requests");
  let sent = 0;
  for (const r of due) {
    const claimed = await db.$executeRaw`UPDATE "Request" SET "unpickedNotifiedFor" = ${r.groupId} WHERE id = ${r.id} AND "groupId" = ${r.groupId} AND "technicianId" IS NULL AND "unpickedNotifiedFor" IS DISTINCT FROM ${r.groupId}`;
    if (claimed !== 1) continue;
    const full = await db.request.findUniqueOrThrow({ where: { id: r.id }, include: NOTIFY_INCLUDE });
    const told = await notifyRequest(db, "request.unpicked.group", full, await groupNoticeAddresses(db, r.groupId, "unpicked"), settings, { "group.waiting": waited(Number(r.waited)) });
    if (told.length) sent++;
  }
  return { sent };
}
