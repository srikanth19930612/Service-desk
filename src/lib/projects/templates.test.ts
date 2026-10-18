import { describe, expect, it } from "vitest";
import { milestonesAsText, planDates, readMilestones, readTasks, tasksAsText } from "./templates";

describe("project templates", () => {
  it("read milestones and tasks, refusing duplicates and unknown milestones", () => {
    const m = readMilestones("Design sign-off; 10\nGo live; 30\n");
    expect(m).toEqual({ milestones: [{ title: "Design sign-off", offsetDays: 10 }, { title: "Go live", offsetDays: 30 }] });
    expect(readMilestones("A\na").error).toMatch(/twice/);
    expect(readMilestones("A; -3").error).toMatch(/whole number/);

    const t = readTasks("Gather requirements; design sign-off; 0; 5; 16\nTrain staff; Go live; 25\nWrite notes", m.milestones);
    expect(t.tasks).toEqual([
      { title: "Gather requirements", milestone: "Design sign-off", startOffsetDays: 0, durationDays: 5, estimatedHours: 16 },
      { title: "Train staff", milestone: "Go live", startOffsetDays: 25, durationDays: null, estimatedHours: null },
      { title: "Write notes", milestone: null, startOffsetDays: null, durationDays: null, estimatedHours: null },
    ]);
    expect(readTasks("Do it; Nowhere", m.milestones).error).toMatch(/no milestone "Nowhere"/);
    expect(tasksAsText(t.tasks)).toBe("Gather requirements; Design sign-off; 0; 5; 16\nTrain staff; Go live; 25\nWrite notes");
    expect(milestonesAsText(m.milestones)).toBe("Design sign-off; 10\nGo live; 30");
  });

  it("dates everything from the project start, or leaves it undated", () => {
    const ms = [{ title: "Go live", offsetDays: 30 }];
    const ts = [{ title: "Build", milestone: null, startOffsetDays: 2, durationDays: 5, estimatedHours: null }];
    const start = new Date("2026-11-02T00:00:00Z");
    const p = planDates(start, ms, ts);
    expect(p.milestones[0].dueDate?.toISOString()).toBe("2026-12-02T00:00:00.000Z");
    expect(p.tasks[0].startDate?.toISOString()).toBe("2026-11-04T00:00:00.000Z");
    expect(p.tasks[0].dueDate?.toISOString()).toBe("2026-11-09T00:00:00.000Z");
    const none = planDates(null, ms, ts);
    expect(none.milestones[0].dueDate).toBeNull();
    expect(none.tasks[0].startDate).toBeNull();
  });
});
