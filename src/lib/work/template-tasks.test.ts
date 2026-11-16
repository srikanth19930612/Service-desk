// Phase 198: which task templates a problem, change or release offers, and the task each one makes.
import { describe, expect, it } from "vitest";
import { MAX_TEMPLATES_AT_ONCE, offeredForWork, WORK_TEMPLATE_MODULE, workTemplateInput } from "@/lib/work/template-tasks";

const t = (modules: string[], isActive = true) => ({ modules, isActive });

describe("the templates a record offers", () => {
  it("are those switched on for its module or for every module", () => {
    expect(WORK_TEMPLATE_MODULE).toEqual({ problem: "PROBLEM", change: "CHANGE", release: "RELEASE" });
    for (const kind of ["problem", "change", "release"] as const) expect(offeredForWork(kind)(t([]))).toBe(true);
    expect(offeredForWork("problem")(t(["PROBLEM", "REQUEST"]))).toBe(true);
    expect(offeredForWork("change")(t(["PROBLEM"]))).toBe(false);
    expect(offeredForWork("release")(t(["RELEASE"]))).toBe(true);
    // Standalone tasks, requests or projects only: not on these records.
    expect(offeredForWork("problem")(t(["GENERAL"]))).toBe(false);
    expect(offeredForWork("problem")(t(["REQUEST", "PROJECT"]))).toBe(false);
    // Switched off: never.
    expect(offeredForWork("problem")(t([], false))).toBe(false);
    expect(offeredForWork("problem")(t(["PROBLEM"], false))).toBe(false);
  });

  it("are taken at most twenty at a time, as on a project", () => {
    expect(MAX_TEMPLATES_AT_ONCE).toBe(20);
  });
});

describe("the task a template makes", () => {
  const now = new Date("2026-11-16T10:00:00Z");
  const template = {
    title: "Restore the backup",
    description: "From last night's set",
    taskTypeId: "type-1",
    groupId: "group-1",
    priorityId: "prio-1",
    dueInHours: 36,
    estimatedMinutes: 90,
    additionalCost: { toString: () => "120.50" },
    notifyBeforeMinutes: 30,
  };

  it("has the template's fields, nobody's yet, on no stage, due that many hours from now", () => {
    expect(workTemplateInput(template, now)).toEqual({
      title: "Restore the backup",
      description: "From last night's set",
      taskTypeId: "type-1",
      groupId: "group-1",
      priorityId: "prio-1",
      estimatedMinutes: 90,
      additionalCost: "120.50",
      notifyBeforeMinutes: 30,
      ownerId: null,
      dueAt: new Date("2026-11-17T22:00:00Z"),
      stage: null,
    });
  });

  it("is due at no moment when the template sets none, and costs nothing extra when it says nothing", () => {
    const plain = workTemplateInput({ ...template, dueInHours: null, additionalCost: null, estimatedMinutes: null }, now);
    expect(plain.dueAt).toBeNull();
    expect(plain.additionalCost).toBeNull();
    expect(plain.estimatedMinutes).toBeNull();
    expect(workTemplateInput({ ...template, dueInHours: 0 }, now).dueAt).toBeNull();
  });
});
