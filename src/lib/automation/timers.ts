// Timer custom actions: wait for a duration on a request, then run more actions. The worker
// ticks running timers every minute; a tick can abort (conditions met), clear (request
// closed), pause (stop-timer status) or end a timer.
import { db } from "@/lib/db";
import { addBusinessMinutes } from "@/lib/requests/business-hours";
import { loadCalendar } from "@/lib/requests/calendar";
import { evaluateCriteria } from "@/lib/requests/criteria";
import { SYSTEM_ACTOR, subjectForRequest } from "@/lib/requests/service";
import { parseAction, timerMinutes, type TimerConfig } from "./actions";
import type * as z from "zod";

type Config = z.infer<typeof TimerConfig>;

/** Starts a timer unless the same action already has one running on this request. */
export async function startTimer(action: { id: string; name: string }, config: Config, requestId: string, depth = 0) {
  if (depth > 3) return null;
  const running = await db.requestTimer.findFirst({ where: { requestId, actionId: action.id, status: "RUNNING" } });
  if (running) return running;
  const request = await db.request.findUniqueOrThrow({ where: { id: requestId }, select: { siteId: true } });
  const now = new Date();
  const minutes = Math.max(1, timerMinutes(config));
  const endsAt = config.operationalHours ? addBusinessMinutes(now, minutes, await loadCalendar(request.siteId, db)) : new Date(now.getTime() + minutes * 60_000);
  return db.requestTimer.create({ data: { requestId, actionId: action.id, endsAt, lastTickAt: now } });
}

async function finish(id: string, status: "ENDED" | "ABORTED" | "CLEARED", now: Date) {
  // Claim the timer so two workers never run its actions twice.
  const claim = await db.requestTimer.updateMany({ where: { id, status: "RUNNING" }, data: { status, endedAt: now } });
  return claim.count === 1;
}

/** Worker: looks at every running timer once. Returns how many ended, aborted and were cleared. */
export async function tickTimers(now = new Date()) {
  const { runCustomActions } = await import("./run");
  const out = { ended: 0, aborted: 0, cleared: 0, paused: 0 };
  const timers = await db.requestTimer.findMany({
    where: { status: "RUNNING" },
    include: { action: true, request: { select: { isDeleted: true, status: { select: { stopTimer: true, statusType: true } } } } },
    orderBy: { endsAt: "asc" },
    take: 500,
  });
  for (const t of timers) {
    const action = parseAction(t.action);
    const config = action?.kind === "TIMER" ? action.config : null;
    if (!config || t.request.isDeleted || (config.clearOnClose && t.request.status.statusType === "COMPLETED")) {
      if (await finish(t.id, "CLEARED", now)) out.cleared++;
      continue;
    }
    if (config.abortWhen && config.abortWhen.conditions.length) {
      const subject = await subjectForRequest(db, t.requestId);
      if (subject && evaluateCriteria(config.abortWhen, subject)) {
        if (await finish(t.id, "ABORTED", now)) {
          out.aborted++;
          await runCustomActions(config.onAbort, t.requestId, SYSTEM_ACTOR, `Timer "${t.action.name}" aborted`, 1);
        }
        continue;
      }
    }
    if (config.pauseAtStop && t.request.status.stopTimer) {
      // Standing still: push the end out by the time that passed since the last look.
      const gap = Math.max(0, now.getTime() - t.lastTickAt.getTime());
      await db.requestTimer.update({ where: { id: t.id }, data: { endsAt: new Date(t.endsAt.getTime() + gap), lastTickAt: now } });
      out.paused++;
      continue;
    }
    if (t.endsAt.getTime() <= now.getTime()) {
      if (await finish(t.id, "ENDED", now)) {
        out.ended++;
        await runCustomActions(config.onEnd, t.requestId, SYSTEM_ACTOR, `Timer "${t.action.name}" ended`, 1);
      }
      continue;
    }
    await db.requestTimer.update({ where: { id: t.id }, data: { lastTickAt: now } });
  }
  return out;
}
