// Phase 244: a request's Time Elapsed Analysis from its history, in working time of its site's
// calendar (Setup > Operational hours and holidays).
import { db } from "@/lib/db";
import { businessMinutesBetween } from "./business-hours";
import { loadCalendar } from "./calendar";
import { elapsedSummary, lifeEnd, movesOf, outsideHold, staysOf, timeByValue, type ElapsedField, type Measure } from "./time-elapsed";

export async function requestTimeElapsed(requestId: string, now = new Date()) {
  const request = await db.request.findUniqueOrThrow({
    where: { id: requestId },
    select: {
      createdAt: true,
      closedAt: true,
      resolvedAt: true,
      firstRespondedAt: true,
      siteId: true,
      status: { select: { name: true, statusType: true } },
      group: { select: { name: true } },
      technician: { select: { name: true } },
      sla: { select: { name: true } },
    },
  });
  const [entries, holdStatuses, calendar] = await Promise.all([
    db.auditLog.findMany({ where: { entityType: "Request", entityId: requestId }, orderBy: { createdAt: "asc" }, select: { createdAt: true, changes: true } }),
    db.status.findMany({ where: { stopTimer: true }, select: { name: true } }),
    loadCalendar(request.siteId),
  ]);
  const measure: Measure = (from, to) => businessMinutesBetween(from, to, calendar);
  const end = lifeEnd({ completed: request.status.statusType === "COMPLETED", closedAt: request.closedAt, resolvedAt: request.resolvedAt }, now);
  const stays = (field: ElapsedField, current: string | null) => staysOf(request.createdAt, end, movesOf(entries, field), current);
  const status = stays("statusId", request.status.name);
  const group = stays("groupId", request.group?.name ?? null);
  const technician = stays("technicianId", request.technician?.name ?? null);
  const held = new Set(holdStatuses.map((s) => s.name));
  const onHold = (name: string | null) => name !== null && held.has(name);
  const working = outsideHold(measure, status.filter((s) => onHold(s.value)));
  return {
    summary: elapsedSummary({ createdAt: request.createdAt, end, status, group, technician, onHold, firstRespondedAt: request.firstRespondedAt, resolvedAt: request.resolvedAt, measure }),
    byStatus: timeByValue(status, measure),
    // Group and technician times leave out the time on hold, as the reference's do.
    byGroup: timeByValue(group, working),
    byTechnician: timeByValue(technician, working),
    sla: request.sla?.name ?? null,
    aroundTheClock: calendar.is24x7,
    completed: request.status.statusType === "COMPLETED",
  };
}
