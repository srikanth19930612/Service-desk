import { describe, expect, it } from "vitest";
import { downtimeSummary, downtimeWindow, inPeriod, periodRange } from "./downtime-summary";

const now = new Date("2026-10-31T10:00:00Z");
const d = (scheduledStart: string, scheduledEnd: string, actualStart: string | null = null, actualEnd: string | null = null) => ({
  scheduledStart: new Date(scheduledStart),
  scheduledEnd: new Date(scheduledEnd),
  actualStart: actualStart ? new Date(actualStart) : null,
  actualEnd: actualEnd ? new Date(actualEnd) : null,
});

describe("the downtimes tab's periods", () => {
  it("run back from now, or cover the previous whole week, month, quarter or year", () => {
    expect(periodRange("7d", now, "UTC")).toEqual({ from: new Date("2026-10-25T00:00:00Z"), to: now });
    expect(periodRange("30d", now, "UTC").from).toEqual(new Date("2026-10-02T00:00:00Z"));
    // 31 October 2026 is a Saturday: last week is Monday 19 to Sunday 25 (or Saturday 24 to Friday 30 when the week starts on Saturday).
    expect(periodRange("week", now, "UTC")).toEqual({ from: new Date("2026-10-19T00:00:00Z"), to: new Date("2026-10-26T00:00:00Z") });
    expect(periodRange("week", now, "UTC", { weekStart: 6 })).toEqual({ from: new Date("2026-10-24T00:00:00Z"), to: new Date("2026-10-31T00:00:00Z") });
    expect(periodRange("month", now, "UTC")).toEqual({ from: new Date("2026-09-01T00:00:00Z"), to: new Date("2026-10-01T00:00:00Z") });
    expect(periodRange("quarter", now, "UTC")).toEqual({ from: new Date("2026-07-01T00:00:00Z"), to: new Date("2026-10-01T00:00:00Z") });
    expect(periodRange("year", now, "UTC")).toEqual({ from: new Date("2025-01-01T00:00:00Z"), to: new Date("2026-01-01T00:00:00Z") });
    expect(periodRange("all", now, "UTC")).toEqual({ from: null, to: null });
    // A custom range is read in the zone, its end day included; a missing or bad end leaves it open.
    expect(periodRange("custom", now, "Asia/Tokyo", { from: "2026-10-01", to: "2026-10-10" })).toEqual({ from: new Date("2026-09-30T15:00:00Z"), to: new Date("2026-10-10T15:00:00Z") });
    expect(periodRange("custom", now, "UTC", { from: "2026-10-01", to: "nope" })).toEqual({ from: new Date("2026-10-01T00:00:00Z"), to: null });
  });

  it("pick the downtimes that touch the period, by their actual times once known", () => {
    const planned = d("2026-10-20T08:00:00Z", "2026-10-20T10:00:00Z");
    const ran = d("2026-10-20T08:00:00Z", "2026-10-20T10:00:00Z", "2026-10-28T08:00:00Z", "2026-10-28T09:00:00Z");
    const running = d("2026-10-30T08:00:00Z", "2026-10-30T10:00:00Z", "2026-10-31T09:00:00Z");
    expect(downtimeWindow(running, now)).toEqual({ from: new Date("2026-10-31T09:00:00Z"), to: now });
    const last7 = periodRange("7d", now, "UTC");
    expect(inPeriod(planned, last7, now)).toBe(false);
    expect(inPeriod(ran, last7, now)).toBe(true);
    expect(inPeriod(running, last7, now)).toBe(true);
    expect(inPeriod(planned, periodRange("all", now, "UTC"), now)).toBe(true);
    // One that ends exactly as the period starts is not in it.
    expect(inPeriod(d("2026-10-24T20:00:00Z", "2026-10-25T00:00:00Z"), last7, now)).toBe(false);
  });

  it("sum the time down in the period once, however the downtimes overlap", () => {
    const range = periodRange("custom", now, "UTC", { from: "2026-10-01", to: "2026-10-10" });
    const s = downtimeSummary(
      [
        d("2026-10-02T00:00:00Z", "2026-10-02T06:00:00Z"), // 6 h planned
        d("2026-10-02T03:00:00Z", "2026-10-02T09:00:00Z"), // overlaps the first by 3 h
        d("2026-09-30T20:00:00Z", "2026-10-01T02:00:00Z"), // 2 h inside the period
        d("2026-10-20T00:00:00Z", "2026-10-20T01:00:00Z"), // outside
      ],
      range,
      now,
    );
    expect(s.totalMinutes).toBe(10 * 24 * 60);
    expect(s.downMinutes).toBe(11 * 60);
    expect(s.upMinutes).toBe(s.totalMinutes - 11 * 60);
    expect(s.downPercent).toBe(4.6);
    expect(s.upPercent).toBe(95.4);
    // All: from the earliest downtime to now; a period into the future stops now.
    const all = downtimeSummary([d("2026-10-30T10:00:00Z", "2026-10-30T11:00:00Z"), d("2031-01-01T00:00:00Z", "2031-01-02T00:00:00Z")], periodRange("all", now, "UTC"), now);
    expect(all.from).toEqual(new Date("2026-10-30T10:00:00Z"));
    expect(all.to).toEqual(now);
    expect(all.downMinutes).toBe(60);
    expect(downtimeSummary([], periodRange("all", now, "UTC"), now)).toMatchObject({ totalMinutes: 0, downPercent: 0, upPercent: 0 });
  });
});
