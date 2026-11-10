import { describe, expect, it } from "vitest";
import { barColumns, dayLabel, durationDays, ganttZoom, headerCells, holidayTest, isWeekend, spanDays, taskMatches, taskParent, timeline, toggleOpen, typedDay } from "./gantt";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("Gantt arithmetic", () => {
  it("counts the reference's duration in whole days", () => {
    expect(durationDays({ start: d("2026-10-17"), end: d("2026-11-16") })).toBe(30);
    expect(durationDays({ start: d("2026-10-17"), end: null })).toBe(1);
    expect(durationDays({ start: null, end: null })).toBe(0);
    // Both: from the earliest start to the latest end.
    expect(durationDays({ start: d("2026-10-17"), end: d("2026-11-16") }, { start: d("2026-10-17"), end: d("2026-11-21") })).toBe(35);
  });

  it("makes one date a one-day span", () => {
    expect(spanDays({ start: d("2026-10-17"), end: null })).toEqual({ from: "2026-10-17", to: "2026-10-17" });
    expect(spanDays({ start: null, end: null })).toBeNull();
    // Actual dates are moments: 01:00 in Kolkata is still the previous day in UTC.
    const early = new Date("2026-10-16T19:30:00Z");
    expect(spanDays({ start: early, end: early })).toEqual({ from: "2026-10-16", to: "2026-10-16" });
    expect(spanDays({ start: early, end: early }, "Asia/Kolkata")).toEqual({ from: "2026-10-17", to: "2026-10-17" });
  });

  it("hangs a task under its milestone only when that milestone is shown", () => {
    const shown = new Set(["m1"]);
    expect(taskParent({ milestoneId: "m1" }, shown)).toBe("m1");
    expect(taskParent({ milestoneId: "m2" }, shown)).toBeNull();
    expect(taskParent({ milestoneId: null }, shown)).toBeNull();
  });

  it("filters tasks as the reference's tasks menu does", () => {
    const late = { status: "OPEN", dueDate: d("2026-10-01") };
    const done = { status: "COMPLETED", dueDate: d("2026-10-01") };
    expect(taskMatches("overdue", late, "2026-10-02")).toBe(true);
    expect(taskMatches("overdue", done, "2026-10-02")).toBe(false);
    expect(taskMatches("pending", { status: "CANCELED", dueDate: null }, "2026-10-02")).toBe(false);
    expect(taskMatches("completed", done, "2026-10-02")).toBe(true);
  });

  it("draws from the day before the first bar to the day after the last, today included", () => {
    const t = timeline({ spans: [{ from: "2026-10-05", to: "2026-10-07" }], today: "2026-10-06", zoom: "days" });
    expect(t.days).toEqual(["2026-10-04", "2026-10-05", "2026-10-06", "2026-10-07", "2026-10-08"]);
    expect(t.cutBefore + t.cutAfter).toBe(0);
  });

  it("leaves weekends and holidays out when asked, and cuts a range too long for the zoom", () => {
    const holiday = holidayTest([{ date: d("2020-10-07"), recurring: true }]);
    const t = timeline({ spans: [], today: "2026-10-02", from: "2026-10-02", to: "2026-10-09", zoom: "days", exclude: (iso) => isWeekend(iso) || holiday(iso) });
    expect(t.days).toEqual(["2026-10-02", "2026-10-05", "2026-10-06", "2026-10-08", "2026-10-09"]);
    const long = timeline({ spans: [], today: "2026-01-01", from: "2026-01-01", to: "2027-12-31", zoom: "days" });
    expect(long.days).toHaveLength(400);
    expect([long.cutBefore, long.cutAfter]).toEqual([0, 730 - 400]);
  });

  it("keeps today in view when an old project makes the range too long", () => {
    const t = timeline({ spans: [{ from: "2024-01-10", to: "2024-02-10" }], today: "2026-11-02", zoom: "days" });
    expect(t.days).toContain("2026-11-02");
    expect(t.days).toHaveLength(400);
    expect(t.cutBefore).toBeGreaterThan(0);
    expect(t.cutAfter).toBe(0);
    // With work far ahead too, today sits a quarter of the way in.
    const both = timeline({ spans: [{ from: "2024-01-10", to: "2029-02-10" }], today: "2026-11-02", zoom: "days" });
    expect(both.days.indexOf("2026-11-02")).toBe(100);
    expect(both.cutBefore).toBeGreaterThan(0);
    expect(both.cutAfter).toBeGreaterThan(0);
  });

  it("places a bar on the drawn days it covers", () => {
    const days = ["2026-10-02", "2026-10-05", "2026-10-06"];
    expect(barColumns(days, { from: "2026-10-03", to: "2026-10-05" })).toEqual({ start: 1, end: 1 });
    expect(barColumns(days, { from: "2026-10-03", to: "2026-10-04" })).toBeNull();
  });

  it("heads the columns by day, week or month", () => {
    expect(dayLabel("2026-10-19")).toBe("19 Oct, 26");
    const days = ["2026-10-30", "2026-10-31", "2026-11-01", "2026-11-02"];
    expect(headerCells(days, "months")).toEqual([
      { label: "Oct 2026", span: 2 },
      { label: "Nov 2026", span: 2 },
    ]);
    expect(headerCells(days, "weeks")).toEqual([
      { label: "26 Oct, 26", title: "Week of 26 Oct, 26", span: 3 },
      { label: "02 Nov, 26", title: "Week of 02 Nov, 26", span: 1 },
    ]);
    expect(headerCells(["2026-10-31"], "days")).toEqual([{ label: "31 Oct", title: "31 Oct, 26", span: 1, weekend: true }]);
  });

  it("reads settings from the address safely", () => {
    expect(ganttZoom("weeks")).toBe("weeks");
    expect(ganttZoom("hours")).toBe("days");
    expect(typedDay("2026-02-30x")).toBeNull();
    expect(toggleOpen(["a"], "a")).toEqual([]);
    expect(toggleOpen(["a"], "b")).toEqual(["a", "b"]);
  });
});
