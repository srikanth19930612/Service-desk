// Phase 237: a request's Stop timer and Start timer (its own clock) in the Actions menu.
import { describe, expect, it } from "vitest";
import { TIMER_TARGET, timerActionOf } from "./request-timer";

describe("the request's own timer", () => {
  it("offers Stop timer while the clock runs, Start timer while the status stops it, nothing once completed", () => {
    expect(timerActionOf({ statusType: "IN_PROGRESS", stopTimer: false })).toBe("stop");
    expect(timerActionOf({ statusType: "IN_PROGRESS", stopTimer: true })).toBe("start");
    expect(timerActionOf({ statusType: "COMPLETED", stopTimer: true })).toBeNull();
    expect(timerActionOf({ statusType: "COMPLETED", stopTimer: false })).toBeNull();
  });

  it("stops into On Hold and starts into Open, as the reference does", () => {
    expect(TIMER_TARGET).toEqual({ stop: "on_hold", start: "open" });
  });
});
