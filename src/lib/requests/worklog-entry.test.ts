// Phase 245: the reference's Add Worklog: executed time, time taken and charges.
import { describe, expect, it } from "vitest";
import { businessMinutesBetween, type BusinessCalendar } from "./business-hours";
import { enteredMinutes, isSpanError, worklogCharges, worklogSpan, worklogSummary, type WorklogSpanInput } from "./worklog-entry";

const CAL: BusinessCalendar = {
  timeZone: "Asia/Kolkata",
  is24x7: false,
  days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: weekday >= 1 && weekday <= 5, startMinute: 540, endMinute: 1080 })),
  holidays: [],
};
const measure = (a: Date, b: Date) => businessMinutesBetween(a, b, CAL);
const ist = (s: string) => new Date(`${s}:00+05:30`);
// Wednesday 18 November 2026, 12:00 in India.
const NOW = ist("2026-11-18T12:00");
const input = (over: Partial<WorklogSpanInput>): WorklogSpanInput => ({ hours: "", minutes: "", start: null, end: null, includeNonOperational: false, ...over });
const span = (over: Partial<WorklogSpanInput>) => worklogSpan(input(over), NOW, measure);

describe("a worklog's time", () => {
  it("reads the time taken, blank meaning work it out", () => {
    expect(enteredMinutes("", "")).toBeNull();
    expect(enteredMinutes("1", "")).toBe(60);
    expect(enteredMinutes("1.5", "10")).toBe(100);
    expect(enteredMinutes("", "45")).toBe(45);
    expect(enteredMinutes("-1", "")).toBeNaN();
    expect(enteredMinutes("x", "")).toBeNaN();
  });

  it("works out the time taken from the start and end in working hours", () => {
    // Tuesday 17:00 to Wednesday 10:00: an hour each day.
    expect(span({ start: ist("2026-11-17T17:00"), end: ist("2026-11-18T10:00") })).toEqual({ minutes: 120, startedAt: ist("2026-11-17T17:00"), endedAt: ist("2026-11-18T10:00") });
    // Every minute with non-operational hours included.
    expect(span({ start: ist("2026-11-17T17:00"), end: ist("2026-11-18T10:00"), includeNonOperational: true })).toMatchObject({ minutes: 17 * 60 });
    // The time typed wins over the span.
    expect(span({ start: ist("2026-11-17T17:00"), end: ist("2026-11-18T10:00"), hours: "0", minutes: "30" })).toMatchObject({ minutes: 30 });
  });

  it("refuses a span with no working time unless the time is typed or non-operational hours count", () => {
    const night = { start: ist("2026-11-17T20:00"), end: ist("2026-11-17T22:00") };
    const refused = span(night);
    expect(isSpanError(refused) && refused.field).toBe("minutes");
    expect(span({ ...night, includeNonOperational: true })).toMatchObject({ minutes: 120 });
    expect(span({ ...night, minutes: "40" })).toMatchObject({ minutes: 40 });
  });

  it("places the time from a start alone, an end alone, or now", () => {
    expect(span({ start: ist("2026-11-18T09:00"), hours: "1" })).toEqual({ minutes: 60, startedAt: ist("2026-11-18T09:00"), endedAt: ist("2026-11-18T10:00") });
    expect(span({ end: ist("2026-11-18T11:00"), minutes: "30" })).toEqual({ minutes: 30, startedAt: ist("2026-11-18T10:30"), endedAt: ist("2026-11-18T11:00") });
    expect(span({ minutes: "15" })).toEqual({ minutes: 15, startedAt: ist("2026-11-18T11:45"), endedAt: NOW });
  });

  it("refuses what cannot be logged", () => {
    const field = (over: Partial<WorklogSpanInput>) => {
      const s = span(over);
      return isSpanError(s) ? [s.field, s.error] : null;
    };
    expect(field({})).toEqual(["minutes", "Enter the time taken."]);
    expect(field({ minutes: "0" })).toEqual(["minutes", "Enter at least one minute."]);
    expect(field({ hours: "200" })).toEqual(["minutes", "One entry can hold at most a week."]);
    expect(field({ start: ist("2026-11-18T10:00"), end: ist("2026-11-18T09:00") })).toEqual(["end", "The end must be after the start."]);
    expect(field({ end: ist("2026-11-19T10:00"), minutes: "5" })).toEqual(["end", "The work cannot end in the future."]);
    expect(field({ start: ist("2026-11-18T11:30"), hours: "2" })).toEqual(["start", "The work cannot end in the future."]);
    expect(field({ start: new Date(Number.NaN), minutes: "5" })).toEqual(["start", "Enter a valid start."]);
  });
});

describe("a worklog's charges", () => {
  it("are the time taken times the cost per hour, plus other charges", () => {
    expect(worklogCharges(90, 100, 25)).toEqual({ tech: 150, other: 25, total: 175 });
    expect(worklogCharges(20, null, 0)).toEqual({ tech: 0, other: 0, total: 0 });
    expect(worklogCharges(45, 40, 12.5)).toEqual({ tech: 30, other: 12.5, total: 42.5 });
  });

  it("add up as the reference's totals: technicians, others and the whole", () => {
    expect(
      worklogSummary([
        { minutes: 60, cost: "100.00", otherCharges: "20.00" },
        { minutes: 30, cost: 50, otherCharges: 0 },
      ]),
    ).toEqual({ technicians: { minutes: 90, charges: 150 }, others: { charges: 20 }, total: { minutes: 90, charges: 170 } });
    expect(worklogSummary([])).toEqual({ technicians: { minutes: 0, charges: 0 }, others: { charges: 0 }, total: { minutes: 0, charges: 0 } });
  });
});
