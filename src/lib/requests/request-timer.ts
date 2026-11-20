// Phase 237: the reference's Stop Timer and Start Timer in a request's Actions menu: the request's
// own clock (its SLA timer), not a person's worklog timer. Stop Timer puts the request On Hold (with
// comments and, if wanted, a status change scheduled for later); Start Timer moves it back to Open.
// Pure.

export type TimerAction = "stop" | "start";

/**
 * What the Actions menu offers for a request in this status: Start timer while its status stops the
 * clock, Stop timer while the clock runs, nothing once the request is completed.
 */
export function timerActionOf(status: { statusType: string; stopTimer: boolean }): TimerAction | null {
  if (status.statusType === "COMPLETED") return null;
  return status.stopTimer ? "start" : "stop";
}

/** The built-in status each action moves the request to. */
export const TIMER_TARGET: Record<TimerAction, string> = { stop: "on_hold", start: "open" };
