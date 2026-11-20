// Phase 230: the reference's worklog timer as the request's Properties and the request list show it:
// who is working on the request (the technicians whose timer runs), how long each timer has run,
// and the request's tasks done. Pure. A running timer is a worklog without an end
// (service-extras.ts: startTimer, discardTimer, addWorklog's useTimer).

/**
 * Who is working on the request, worded for the person looking: their own timer, and the others'.
 * Phase 235: or on a task (`noun`).
 */
export function workingText(mine: boolean, others: number, noun: "request" | "task" = "request"): string {
  const on = `working on this ${noun}`;
  if (!mine) {
    if (others <= 0) return `No one is ${on}`;
    return others === 1 ? `1 technician is ${on}` : `${others} technicians are ${on}`;
  }
  if (others <= 0) return `I am ${on}`;
  return others === 1 ? `I and one other technician are ${on}` : `I and ${others} other technicians are ${on}`;
}

/** The running timers as the viewer sees them: whether one is theirs, and how many others run. */
export function workingOf(technicianIds: readonly string[], viewerId: string) {
  const people = new Set(technicianIds);
  const mine = people.has(viewerId);
  return { mine, others: people.size - (mine ? 1 : 0), count: people.size };
}

/** "00h 05m", "12h 30m": how long a timer has run. */
export function elapsedText(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}h ${String(m % 60).padStart(2, "0")}m`;
}

/** The request's tasks done (completed) of all, as a share: none without tasks. */
export function taskProgress(done: number, total: number): { done: number; total: number; percent: number } | null {
  if (total <= 0) return null;
  const d = Math.min(Math.max(0, done), total);
  return { done: d, total, percent: Math.floor((d / total) * 100) };
}
