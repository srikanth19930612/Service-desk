import { describe, expect, it } from "vitest";
import type { BusinessCalendar } from "./business-hours";
import { computeDueDates, pauseClock, resumeClock, type SlaState } from "./sla";

const cal: BusinessCalendar = {
  timeZone: "Asia/Kolkata",
  is24x7: false,
  days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: weekday >= 1 && weekday <= 5, startMinute: 540, endMinute: 1080 })),
  holidays: [],
};
const sla = { responseMinutes: 30, resolutionMinutes: 240, ignoreOperationalHours: false, includeHolidays: false };
const at = (s: string) => new Date(s);

describe("SLA clock", () => {
  // Wed 2026-10-14 10:00 IST
  const created = at("2026-10-14T04:30:00Z");
  const due = computeDueDates(created, sla, cal);

  it("computes response and resolution due dates in business time", () => {
    expect(due.responseDueAt?.toISOString()).toBe("2026-10-14T05:00:00.000Z"); // 10:30 IST
    expect(due.resolutionDueAt.toISOString()).toBe("2026-10-14T08:30:00.000Z"); // 14:00 IST
  });

  it("pausing and resuming pushes the due date by the time spent on hold", () => {
    const state: SlaState = { ...due, firstRespondedAt: null, slaPausedAt: null, slaRemainingMinutes: null, slaResponseRemainingMinutes: null };
    // Paused at 11:00 IST -> 180 business minutes left; response had -30 (already due) -> 0 left
    const paused = pauseClock(state, at("2026-10-14T05:30:00Z"), sla, cal);
    expect(paused.slaRemainingMinutes).toBe(180);
    expect(paused.slaResponseRemainingMinutes).toBe(0);

    // Resumed next day Thu 10:00 IST -> due 13:00 IST
    const resumed = resumeClock({ ...state, ...paused } as SlaState, at("2026-10-15T04:30:00Z"), sla, cal);
    expect(resumed.resolutionDueAt?.toISOString()).toBe("2026-10-15T07:30:00.000Z");
    expect(resumed.responseDueAt).toBeUndefined(); // response was already overdue: unchanged
    expect(resumed.slaPausedAt).toBeNull();
  });

  it("does nothing when pausing twice or resuming a running clock", () => {
    const running: SlaState = { ...due, firstRespondedAt: null, slaPausedAt: null, slaRemainingMinutes: null, slaResponseRemainingMinutes: null };
    expect(resumeClock(running, at("2026-10-15T04:30:00Z"), sla, cal)).toEqual({});
    const paused = { ...running, slaPausedAt: at("2026-10-14T05:30:00Z"), slaRemainingMinutes: 100 };
    expect(pauseClock(paused, at("2026-10-14T06:30:00Z"), sla, cal)).toEqual({});
  });

  it("stops tracking the response target once a response was made", () => {
    const responded: SlaState = { ...due, firstRespondedAt: at("2026-10-14T04:40:00Z"), slaPausedAt: null, slaRemainingMinutes: null, slaResponseRemainingMinutes: null };
    expect(pauseClock(responded, at("2026-10-14T05:30:00Z"), sla, cal).slaResponseRemainingMinutes).toBeNull();
  });
});
