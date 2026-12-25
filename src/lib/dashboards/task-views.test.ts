import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { inTaskView, isTaskView, taskOf, weekAround } from "./task-views";

const zone = "Asia/Kolkata";
const at = (iso: string) => DateTime.fromISO(iso, { zone }).toJSDate();
const task = (dueAt: Date | null, more: { wholeDay?: boolean; overdue?: boolean } = {}) => ({ dueAt, wholeDay: false, overdue: false, ...more });

describe("the task list's views (Phase 437)", () => {
  // Friday 25 December 2026.
  const week = weekAround(at("2026-12-25T11:00"), zone, 1);

  it("finds the week from the desk's first weekday", () => {
    expect([week.from.toISODate(), week.to.toISODate()]).toEqual(["2026-12-21", "2026-12-28"]);
    expect(weekAround(at("2026-12-25T11:00"), zone, 7).from.toISODate()).toBe("2026-12-20");
    expect(weekAround(at("2026-12-20T00:10"), zone, 7).from.toISODate()).toBe("2026-12-20");
  });

  it("puts a task in the week by its due time, and a whole-day task by its day", () => {
    const inWeek = (t: ReturnType<typeof task>) => inTaskView(t, "week", week, zone);
    expect(inWeek(task(at("2026-12-27T23:59")))).toBe(true);
    expect(inWeek(task(at("2026-12-28T00:00")))).toBe(false);
    expect(inWeek(task(at("2026-12-20T23:59")))).toBe(false);
    expect(inWeek(task(null))).toBe(false);
    // Kept at midnight UTC: Monday the 21st is in, Monday the 28th is not, also west of Greenwich.
    for (const z of [zone, "America/New_York"]) {
      const w = weekAround(DateTime.fromISO("2026-12-25T11:00", { zone: z }).toJSDate(), z, 1);
      expect(inTaskView(task(new Date("2026-12-21T00:00Z"), { wholeDay: true }), "week", w, z)).toBe(true);
      expect(inTaskView(task(new Date("2026-12-28T00:00Z"), { wholeDay: true }), "week", w, z)).toBe(false);
    }
  });

  it("keeps the overdue ones, and all in the other views", () => {
    expect(inTaskView(task(null), "overdue", week, zone)).toBe(false);
    expect(inTaskView(task(null, { overdue: true }), "overdue", week, zone)).toBe(true);
    expect(inTaskView(task(null), "mine", week, zone)).toBe(true);
    expect([isTaskView("week"), isTaskView("toString"), isTaskView(null)]).toEqual([true, false, false]);
  });

  it("reads a task's address, and nothing else", () => {
    expect(taskOf("/tasks/request/abc")).toEqual({ kind: "request", id: "abc" });
    expect(taskOf("/activities/a_1")).toEqual({ kind: "activity", id: "a_1" });
    for (const h of ["/activities/new", "/activities", "/tasks/other/x", "/tasks/work/x/y", "https://x/tasks/work/x", "/tasks/work/x?edit=1"]) expect(taskOf(h)).toBeNull();
  });
});
