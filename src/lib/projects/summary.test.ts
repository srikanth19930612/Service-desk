import { describe, expect, it } from "vitest";
import { completedSplit, countBy, dayIn, dueSplit, myTaskCounts, percentOf, progressLabel, scheduleProgress } from "./summary";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("project summary", () => {
  it("splits open items into on track and overdue by the day of their scheduled end", () => {
    const items = [
      { due: day("2026-11-01"), done: false },
      { due: day("2026-11-02"), done: false },
      { due: day("2026-11-11"), done: false },
      { due: null, done: false },
      { due: day("2026-10-01"), done: true },
    ];
    // Due today is still on track; no end counts as on track; closed ones are left out.
    expect(dueSplit(items, "2026-11-02")).toEqual({ onTrack: 3, overdue: 1 });
  });

  it("splits completed items into on time and late, by the day they ended in the viewer's zone", () => {
    const items = [
      { due: day("2026-11-16"), done: true, end: new Date("2026-10-17T05:50:00Z") },
      { due: day("2026-11-01"), done: true, end: new Date("2026-11-01T20:00:00Z") },
      { due: null, done: true, end: new Date("2026-12-01T00:00:00Z") },
      { due: day("2026-11-01"), done: false, end: null },
    ];
    // 20:00 UTC on 1 November is already 2 November in Kolkata.
    expect(completedSplit(items, "Asia/Kolkata")).toEqual({ onTime: 2, late: 1 });
    expect(completedSplit(items, "UTC")).toEqual({ onTime: 3, late: 0 });
    expect(dayIn(new Date("2026-11-01T20:00:00Z"), "Asia/Kolkata")).toBe("2026-11-02");
  });

  it("counts the person's own tasks", () => {
    const tasks = [
      { ownerId: "me", status: "COMPLETED" },
      { ownerId: "me", status: "OPEN" },
      { ownerId: "you", status: "OPEN" },
      { ownerId: null, status: "IN_PROGRESS" },
    ];
    expect(myTaskCounts(tasks, "me")).toEqual({ total: 2, pending: 1, completed: 1 });
  });

  it("counts by key in a given order, leaving out empty keys", () => {
    const tasks = [{ s: "COMPLETED" }, { s: "OPEN" }, { s: "OPEN" }];
    expect(countBy(tasks, (t) => t.s, ["OPEN", "IN_PROGRESS", "COMPLETED"])).toEqual([
      { key: "OPEN", count: 2 },
      { key: "COMPLETED", count: 1 },
    ]);
  });

  it("tells the days to the scheduled end, or past it, while the project is open", () => {
    expect(scheduleProgress(day("2026-11-16"), false, "2026-11-02")).toEqual({ days: 14, late: false });
    expect(scheduleProgress(day("2026-10-28"), false, "2026-11-02")).toEqual({ days: 5, late: true });
    expect(scheduleProgress(day("2026-11-16"), true, "2026-11-02")).toBeNull();
    expect(scheduleProgress(null, false, "2026-11-02")).toBeNull();
    expect([progressLabel({ days: 14, late: false }), progressLabel({ days: 1, late: true }), progressLabel({ days: 0, late: false })]).toEqual(["14 days ahead", "1 day late", "Due today"]);
    expect([percentOf(1, 6), percentOf(0, 0)]).toEqual([17, 0]);
  });
});
