// Triggers: after a request is created, edited or trashed, run the custom actions of every
// active trigger whose conditions match. Runs after the change is committed and never
// throws into the caller: a broken trigger is recorded on the request, not shown as an error.
import { db } from "@/lib/db";
import { isWithinBusinessHours } from "@/lib/requests/business-hours";
import { loadCalendar } from "@/lib/requests/calendar";
import { storedCriteriaMatch } from "@/lib/requests/criteria";
import { recordHistory } from "@/lib/requests/history";
import { subjectForRequest, type Actor } from "@/lib/requests/service";
import { runCustomActions } from "./run";

export type TriggerEvent = "create" | "update" | "delete";

export async function runTriggers(event: TriggerEvent, requestId: string, actor: Actor, now = new Date()) {
  try {
    const request = await db.request.findUnique({ where: { id: requestId }, select: { kind: true, siteId: true } });
    if (!request) return [];
    const flag = event === "create" ? { onCreate: true } : event === "update" ? { onUpdate: true } : { onDelete: true };
    const triggers = await db.trigger.findMany({
      where: {
        isActive: true,
        ...flag,
        AND: [{ OR: [{ kind: null }, { kind: request.kind }] }, { OR: [{ siteId: null }, ...(request.siteId ? [{ siteId: request.siteId }] : [])] }],
      },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    });
    if (!triggers.length) return [];
    const needsCalendar = triggers.some((t) => t.executeDuring !== "ANY");
    const inHours = needsCalendar ? isWithinBusinessHours(now, await loadCalendar(request.siteId, db)) : true;
    const subject = await subjectForRequest(db, requestId);
    if (!subject) return [];
    const fired: string[] = [];
    for (const t of triggers) {
      if (t.executeDuring === "WITHIN_HOURS" && !inHours) continue;
      if (t.executeDuring === "OUTSIDE_HOURS" && inHours) continue;
      // Phase 289: a trigger whose conditions cannot be read runs on nothing (not every request).
      if (!storedCriteriaMatch(t.criteria, subject)) continue;
      fired.push(t.name);
      await runCustomActions(t.actionIds, requestId, actor, `Trigger "${t.name}"`);
    }
    return fired;
  } catch (err) {
    console.error(`Triggers on request ${requestId} (${event}) failed:`, err);
    await recordHistory(db, requestId, actor, "automation.failed", { error: err instanceof Error ? err.message : String(err) }).catch(() => undefined);
    return [];
  }
}
