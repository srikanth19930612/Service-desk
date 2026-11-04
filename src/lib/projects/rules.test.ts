import { describe, expect, it } from "vitest";
import { actualSpan, changedFields, closing, complete, EXCLUSIVE, readRules, scheduleProblem, shifted, sumHours } from "./rules";

const day = (s: string) => new Date(`${s}T00:00:00Z`);

describe("project rules", () => {
  it("read what is stored, with anything unknown or missing off", () => {
    expect(readRules({ strict: true, autoClose: "yes", bogus: true })).toMatchObject({ strict: true, autoClose: false, aggregateEffort: false });
    expect(Object.values(readRules(null)).every((v) => v === false)).toBe(true);
    expect(EXCLUSIVE.autoClose).toBe("preventOpenClosure");
    expect(EXCLUSIVE.preventOpenClosure).toBe("autoClose");
  });

  it("tell completed and closing statuses apart (Canceled completes without closing)", () => {
    const canceled = { statusType: "COMPLETED" as const, systemKey: "canceled" };
    expect([complete(canceled), closing(canceled)]).toEqual([true, false]);
    expect(closing({ statusType: "COMPLETED", systemKey: "closed" })).toBe(true);
    expect(complete({ statusType: "PENDING", systemKey: "on_hold" })).toBe(false);
  });

  it("keep milestones and tasks inside the project schedule, by day", () => {
    const project = { startDate: day("2026-11-10"), endDate: day("2026-11-20") };
    expect(scheduleProblem(project, { startDate: day("2026-11-10"), dueDate: day("2026-11-20") })).toBeNull();
    expect(scheduleProblem(project, { startDate: day("2026-11-12"), dueDate: null })).toMatch(/both/);
    expect(scheduleProblem(project, { startDate: day("2026-11-09"), dueDate: day("2026-11-12") })).toMatch(/2026-11-10 to 2026-11-20/);
    expect(scheduleProblem(project, { startDate: day("2026-11-12"), dueDate: day("2026-11-21") })).toMatch(/within/);
    expect(scheduleProblem({ startDate: day("2026-11-10"), endDate: null }, { startDate: day("2026-11-12"), dueDate: day("2026-11-13") })).toMatch(/project needs/);
  });

  it("move dates, add up hours and find the actual span", () => {
    expect(shifted(day("2026-11-10"), 2 * 86_400_000)).toEqual(day("2026-11-12"));
    expect(shifted(null, 1000)).toBeNull();
    expect(sumHours([{ estimatedHours: 3 }, { estimatedHours: null }, { estimatedHours: 2 }])).toBe(5);
    expect(sumHours([{ estimatedHours: null }])).toBeNull();
    const a = new Date("2026-11-03T09:00:00Z");
    const b = new Date("2026-11-05T17:00:00Z");
    expect(actualSpan([{ actualStart: b, actualEnd: null }, { actualStart: a, actualEnd: b }])).toEqual({ start: a, end: b });
    expect(actualSpan([])).toEqual({ start: null, end: null });
  });

  it("list the fields that changed, dates by time and decimals by value", () => {
    const before = { title: "Cabling", dueDate: day("2026-11-12"), additionalCost: { toNumber: () => 50, valueOf: () => 50 }, percent: 100 };
    expect(changedFields(before, { title: "Cabling", dueDate: day("2026-11-12"), additionalCost: 50, percent: 40 }, ["percent"])).toEqual([]);
    expect(changedFields(before, { title: "Wiring", dueDate: day("2026-11-13") })).toEqual(["title", "dueDate"]);
    // A moment comes back from a task form to the minute, from a milestone form as its day.
    const closedAt = { actualEnd: new Date("2026-11-02T09:41:27.512Z") };
    expect(changedFields(closedAt, { actualEnd: new Date("2026-11-02T09:41:00Z") })).toEqual([]);
    expect(changedFields(closedAt, { actualEnd: new Date("2026-11-02T09:42:00Z") })).toEqual(["actualEnd"]);
    expect(changedFields(closedAt, { actualEnd: day("2026-11-02") }, [], "day")).toEqual([]);
    expect(changedFields(closedAt, { actualEnd: day("2026-11-03") }, [], "day")).toEqual(["actualEnd"]);
  });
});
