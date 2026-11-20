// Phases 258-259: leave or a backup set up later moves the technician's open requests (not
// trashed, archived or completed) whose created or due date, as the Delegation settings say,
// falls inside its period: to their backup when one covers that date, else to unassigned when the
// settings say so. One by one through the request service, so history, SLA and notices follow,
// and a hand-off to a backup is not checked again (one hop). "Assignment time" moves nothing here.
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { recordHistory } from "./history";
import { leaveMove, movedHistory } from "./leave-delegation";
import { SYSTEM_ACTOR, updateRequest } from "./service";

export async function moveOpenRequests(technicianId: string, period: { startsAt: Date; endsAt: Date }) {
  const rules = await getSetting("delegation");
  if (!rules.enabled || rules.requestBasedOn === "assignment") return 0;
  const inside = { gte: period.startsAt, lt: period.endsAt };
  let moved = 0;
  for (let after = ""; ; ) {
    const page = await db.request.findMany({
      where: {
        id: { gt: after },
        technicianId,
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
      const move = await leaveMove(db, technicianId, { createdAt: r.createdAt, dueAt: r.resolutionDueAt, at: new Date() });
      if (!move) continue;
      await db.$transaction(async (tx) => {
        await updateRequest(r.id, { technicianId: move.toId }, SYSTEM_ACTOR, { tx, freeMove: true, noLeaveMove: true });
        await recordHistory(tx, r.id, SYSTEM_ACTOR, "request.delegated", movedHistory(move));
      });
      moved++;
    }
    if (page.length < 100) break;
    after = page[page.length - 1].id;
  }
  return moved;
}
