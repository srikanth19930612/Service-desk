// Phase 178: a project task made from a task template.
import { describe, expect, it } from "vitest";
import { offeredInProjects, templateTaskInput } from "./projects/task-template-input";

const template = {
  title: "Back up the data",
  description: "Full backup first.",
  taskTypeId: "tt1",
  groupId: "g1",
  priorityId: "p1",
  dueInHours: 30,
  estimatedMinutes: 90,
  additionalCost: { toString: () => "120.50" },
  notifyBeforeMinutes: 15,
};

describe("a project task from a task template", () => {
  it("takes the template's fields, the estimate in started hours and the due day in the desk's zone", () => {
    // 20:00 UTC on 14 November is 01:30 on the 15th in India; 30 hours later is the 16th.
    const input = templateTaskInput(template, { now: new Date("2026-11-14T20:00:00Z"), zone: "Asia/Kolkata", milestoneId: "m1", ownerId: null });
    expect(input).toEqual({
      title: "Back up the data",
      description: "Full backup first.",
      milestoneId: "m1",
      ownerId: null,
      taskTypeId: "tt1",
      groupId: "g1",
      priorityId: "p1",
      estimatedHours: 2,
      additionalCost: "120.50",
      notifyBeforeMinutes: 15,
      dueDate: new Date("2026-11-16T00:00:00Z"),
    });
  });

  it("leaves out what the template leaves out", () => {
    const bare = { ...template, dueInHours: null, estimatedMinutes: null, additionalCost: null, description: null };
    expect(templateTaskInput(bare, { now: new Date(), zone: "UTC", milestoneId: null, ownerId: "u1" })).toMatchObject({ dueDate: null, estimatedHours: null, additionalCost: null, ownerId: "u1" });
    expect(templateTaskInput({ ...template, estimatedMinutes: 10 }, { now: new Date(), zone: "UTC", milestoneId: null, ownerId: null }).estimatedHours).toBe(1);
  });

  it("is offered in projects when switched on and meant for projects or every module", () => {
    expect(offeredInProjects({ isActive: true, modules: [] })).toBe(true);
    expect(offeredInProjects({ isActive: true, modules: ["REQUEST", "PROJECT"] })).toBe(true);
    expect(offeredInProjects({ isActive: true, modules: ["REQUEST"] })).toBe(false);
    expect(offeredInProjects({ isActive: false, modules: [] })).toBe(false);
  });
});
