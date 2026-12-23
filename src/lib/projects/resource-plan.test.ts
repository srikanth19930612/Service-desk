import { describe, expect, it } from "vitest";
import type { BusinessCalendar } from "@/lib/requests/business-hours";
import { barColourOf, CATEGORICAL, dayBounds, hoursOf, isScheduled, NEUTRAL, OTHER, placeBars, planRows, resourceWindow } from "./resource-plan";

const zone = "Asia/Kolkata";
// Monday to Friday, 09:00 to 18:00, as the reference's demo.
const cal: BusinessCalendar = {
  timeZone: zone,
  is24x7: false,
  days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: weekday >= 1 && weekday <= 5, startMinute: 540, endMinute: 1080 })),
  holidays: [],
};
const at = (s: string) => new Date(`${s}:00+05:30`);
const now = at("2026-11-03T08:00");
const opts = { zone, first: 7, now, cal };
const task = (id: string, ownerId: string | null, start: string | null, end: string | null, status = "OPEN") => ({ id, ownerId, startDate: start ? at(start) : null, dueDate: end ? at(end) : null, status });

// The reference's demo project: Heather's task runs Tue 3 Nov 11:20 to Thu 5 Nov 11:20.
const heather = task("dc", "h", "2026-11-03T11:20", "2026-11-05T11:20");
const sunday = task("cfg", "h", "2026-10-31T11:20", "2026-11-01T11:20");
const legacy = task("legacy", null, "2026-11-01T11:20", "2026-11-03T11:20");
const undated = task("plan", "s", null, null);
const people = [
  { id: "h", name: "Heather Graham" },
  { id: "s", name: "Shawn Adams" },
];

describe("the resource timeline", () => {
  it("shows one day, seven days, four weeks or two months", () => {
    const w = (zoom: string, on?: string) => resourceWindow(zoom, on, opts);
    expect([w("hours").title, w("hours").cells.length, w("hours").previous, w("hours").next]).toEqual(["3 Nov 2026", 24, "2026-11-02", "2026-11-04"]);
    expect([w("days").title, w("days").cells.map((c) => c.kind)]).toEqual(["3 Nov 2026 – 9 Nov 2026", ["working", "working", "working", "working", "weekend", "weekend", "working"]]);
    // Weeks start on the instance's first weekday: Sunday here.
    expect([w("weeks").title, w("weeks").groups.map((g) => g.label), w("weeks").marks.length]).toEqual(["1 Nov 2026 – 28 Nov 2026", ["Nov 1 – Nov 7", "Nov 8 – Nov 14", "Nov 15 – Nov 21", "Nov 22 – Nov 28"], 4]);
    expect([w("months").title, w("months").groups, w("months").marks.length]).toEqual([
      "3 Nov 2026 – 2 Jan 2027",
      [
        { label: "November 2026", span: 28 },
        { label: "December 2026", span: 31 },
        { label: "January 2027", span: 2 },
      ],
      0,
    ]);
    expect(w("bogus", "2026-12-25").zoom).toBe("hours");
    expect(w("hours", "2026-12-25").title).toBe("25 Dec 2026");
    // The working hours of a day, and a holiday.
    const hours = w("hours").cells.map((c) => c.kind);
    expect([hours[8], hours[9], hours[17], hours[18]]).toEqual(["nonworking", "working", "working", "nonworking"]);
    const christmas = resourceWindow("days", "2026-12-21", { ...opts, cal: { ...cal, holidays: [{ date: "2026-12-25", recurring: false }] } });
    expect(christmas.cells.map((c) => c.kind)[4]).toBe("holiday");
  });

  it("counts each person's load against the working time, as the reference does", () => {
    const tasks = [heather, sunday, legacy, undated];
    const rows = (zoom: string, unassigned = false) => planRows(tasks, people, resourceWindow(zoom, undefined, opts), cal, { unassigned });
    // Hours: 11:20 to 18:00 of a nine-hour day.
    expect(rows("hours")[0]).toMatchObject({ label: "Heather Graham", load: 400, capacity: 540, flags: [] });
    // Days: 18 h of 45 h; 2h 20m free on the 3rd, nothing on the 4th, 6h 40m on the 5th.
    const days = rows("days")[0];
    expect([hoursOf(days.load), hoursOf(days.capacity!)]).toEqual([18, 45]);
    expect(days.flags.map((f) => f.free)).toEqual([140, 400, 540, 540]);
    // Weeks: the Sunday task adds nothing; 180 h in four weeks.
    const weeks = rows("weeks", true);
    expect(weeks.map((r) => [r.label, hoursOf(r.load), r.capacity && hoursOf(r.capacity)])).toEqual([
      ["Unassigned", 11.3, null],
      ["Heather Graham", 18, 180],
      ["Shawn Adams", 0, 180],
    ]);
    expect(weeks[0].load).toBe(140 + 540);
    expect(weeks[1].flags.map((f) => [f.free, f.over])).toEqual([
      [27 * 60, 0],
      [45 * 60, 0],
      [45 * 60, 0],
      [45 * 60, 0],
    ]);
    // Months: 44 working days.
    expect(hoursOf(rows("months")[0].capacity!)).toBe(396);
    // Tasks without both dates are listed apart.
    expect(rows("days")[1].unscheduled.map((t) => t.id)).toEqual(["plan"]);
  });

  it("flags the time over when tasks overlap", () => {
    const twice = [heather, task("dc2", "h", "2026-11-04T09:00", "2026-11-04T18:00")];
    const days = planRows(twice, people, resourceWindow("days", undefined, opts), cal, { unassigned: false })[0];
    expect(days.flags.slice(0, 2).map((f) => [f.free, f.over])).toEqual([
      [140, 0],
      [0, 540],
    ]);
    expect(days.lanes).toBe(2);
  });

  it("places the bars as shares of the window, cut where they leave it", () => {
    const win = resourceWindow("days", undefined, opts);
    const bars = placeBars([heather, legacy, task("late", "h", "2026-11-09T09:00", "2026-11-12T09:00")], win.from, win.to);
    expect(bars.map((b) => [b.task.id, b.lane, b.cutStart, b.cutEnd])).toEqual([
      ["legacy", 0, true, false],
      ["dc", 0, false, false],
      ["late", 0, false, true],
    ]);
    const dc = bars[1];
    expect([dc.left.toFixed(2), dc.width.toFixed(2)]).toEqual([((680 / (7 * 1440)) * 100).toFixed(2), ((2 / 7) * 100).toFixed(2)]);
    expect([isScheduled(undated), isScheduled(task("x", null, "2026-11-03T10:00", "2026-11-03T10:00"))]).toEqual([false, false]);
  });

  it("takes a task's calendar days from the first midnight to the last, wherever the viewer is", () => {
    const day = (s: string) => new Date(`${s}T00:00:00Z`);
    const days = { startDate: day("2026-11-03"), dueDate: day("2026-11-05") };
    const iso = (t: { startDate: Date | null; dueDate: Date | null }) => [t.startDate?.toISOString(), t.dueDate?.toISOString()];
    expect(iso(dayBounds(days, zone))).toEqual(["2026-11-02T18:30:00.000Z", "2026-11-05T18:30:00.000Z"]);
    expect(iso(dayBounds(days, "America/New_York"))).toEqual(["2026-11-03T05:00:00.000Z", "2026-11-06T05:00:00.000Z"]);
    // Three working days of nine hours, not two and a bit of a morning.
    const placed = { ...heather, ...dayBounds(days, zone) };
    const row = planRows([placed], people, resourceWindow("days", undefined, opts), cal, { unassigned: false })[0];
    expect([hoursOf(row.load), row.flags.map((f) => f.free)]).toEqual([27, [540, 540]]);
    // A task of one day is that day, not unscheduled.
    expect(isScheduled(dayBounds({ startDate: day("2026-11-03"), dueDate: day("2026-11-03") }, zone))).toBe(true);
    // One date, none, or moments: as they were.
    expect(isScheduled(dayBounds({ startDate: null, dueDate: day("2026-11-03") }, zone))).toBe(false);
    expect(iso(dayBounds(heather, zone))).toEqual(iso(heather));
  });

  it("colours a bar by priority, status or task type", () => {
    const types = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, name: id.toUpperCase() }));
    const label = (s: string) => s.toLowerCase();
    expect(barColourOf("priority", { status: "OPEN", priority: { name: "High", color: "#ff0000" } }, types, label)).toEqual({ colour: "#ff0000", label: "High" });
    expect(barColourOf("priority", { status: "OPEN" }, types, label)).toEqual({ colour: NEUTRAL, label: "Not assigned" });
    expect(barColourOf("status", { status: "IN_PROGRESS" }, types, label)).toEqual({ colour: CATEGORICAL[1], label: "in_progress" });
    expect([barColourOf("type", { status: "OPEN", taskTypeId: "b" }, types, label), barColourOf("type", { status: "OPEN", taskTypeId: "f" }, types, label)]).toEqual([
      { colour: CATEGORICAL[1], label: "B" },
      { colour: OTHER, label: "Other task types" },
    ]);
  });
});
