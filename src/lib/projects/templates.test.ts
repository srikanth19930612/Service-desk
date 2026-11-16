import { describe, expect, it } from "vitest";
import {
  dependenciesAsText,
  dependencyLoop,
  milestonesAsText,
  planDates,
  readDependencies,
  readMilestones,
  readTasks,
  tasksAsText,
  templateGraphInput,
  templateTasks,
  type TemplateTask,
} from "./templates";

const task = (title: string, extra: Partial<TemplateTask> = {}): TemplateTask => ({ title, milestone: null, startOffsetDays: null, durationDays: null, estimatedHours: null, owner: null, after: [], ...extra });

describe("project templates", () => {
  it("read milestones and tasks, refusing duplicates and unknown milestones", () => {
    const m = readMilestones("Design sign-off; 10\nGo live; 30\n");
    expect(m).toEqual({ milestones: [{ title: "Design sign-off", offsetDays: 10 }, { title: "Go live", offsetDays: 30 }] });
    expect(readMilestones("A\na").error).toMatch(/twice/);
    expect(readMilestones("A; -3").error).toMatch(/whole number/);

    const t = readTasks("Gather requirements; design sign-off; 0; 5; 16\nTrain staff; Go live; 25\nWrite notes", m.milestones);
    expect(t.tasks).toEqual([
      task("Gather requirements", { milestone: "Design sign-off", startOffsetDays: 0, durationDays: 5, estimatedHours: 16 }),
      task("Train staff", { milestone: "Go live", startOffsetDays: 25 }),
      task("Write notes"),
    ]);
    expect(readTasks("Do it; Nowhere", m.milestones).error).toMatch(/no milestone "Nowhere"/);
    expect(tasksAsText(t.tasks)).toBe("Gather requirements; Design sign-off; 0; 5; 16\nTrain staff; Go live; 25\nWrite notes");
    expect(milestonesAsText(m.milestones)).toBe("Design sign-off; 10\nGo live; 30");
  });

  it("dates everything from the project start, or leaves it undated", () => {
    const ms = [{ title: "Go live", offsetDays: 30 }];
    const ts = [task("Build", { startOffsetDays: 2, durationDays: 5 })];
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

// Phase 186: task owners (template members) and which task waits on which.
describe("project template task owners", () => {
  const people = [
    { id: "u1", name: "Anita Rao", email: "anita@x.test" },
    { id: "u2", name: "Ben Cole", email: "ben@x.test" },
    { id: "u3", name: "Ben Cole", email: "ben2@x.test" },
  ];

  it("name a member by email, or by a name no other member has", () => {
    const t = readTasks("Plan; ; ; ; ; ANITA@x.test\nBuild; ; ; ; ; anita rao\nTest; ; ; ; ; ben2@x.test", [], people);
    expect(t.tasks.map((x) => x.owner)).toEqual(["u1", "u1", "u3"]);
    expect(tasksAsText(t.tasks, (id) => people.find((p) => p.id === id)?.email)).toBe("Plan; ; ; ; ; anita@x.test\nBuild; ; ; ; ; anita@x.test\nTest; ; ; ; ; ben2@x.test");
  });

  it("refuse someone who is not a member, or a name two members share", () => {
    expect(readTasks("Plan; ; ; ; ; zed@x.test", [], people).error).toMatch(/"zed@x.test" is not a member of this template: a task's owner is one of its members/);
    expect(readTasks("Plan; ; ; ; ; Ben Cole", [], people).error).toMatch(/not a member/);
    // A new template has no members yet: say how to get there.
    expect(readTasks("Plan; ; ; ; ; anita@x.test", []).error).toMatch(/Save the template, add its members under Members, then name the owners/);
  });

  it("are dropped from the box when the member is gone", () => {
    expect(tasksAsText([task("Plan", { owner: "gone" })], () => undefined)).toBe("Plan");
  });
});

describe("project template task dependencies", () => {
  const tasks = [task("Plan cutover"), task("Run cutover"), task("Check"), task("Check")];

  it("read waits by title or by line, one per line", () => {
    const d = readDependencies("Run cutover; plan cutover\n#3; Run cutover\n#4; #3", tasks);
    expect(d.error).toBeUndefined();
    expect(d.tasks.map((t) => t.after)).toEqual([[], [0], [1], [2]]);
    // Shared titles come back as line numbers, the others by title.
    expect(dependenciesAsText(d.tasks)).toBe("Run cutover; Plan cutover\n#3; Run cutover\n#4; #3");
    expect(readDependencies(dependenciesAsText(d.tasks), tasks).tasks.map((t) => t.after)).toEqual([[], [0], [1], [2]]);
  });

  it("refuse unknown, shared and self waits, loops and half lines", () => {
    expect(readDependencies("Run cutover; Nothing", tasks).error).toMatch(/There is no task "Nothing"/);
    expect(readDependencies("Check; Plan cutover", tasks).error).toMatch(/2 tasks are called "Check": name it by its line in the tasks box, e.g. "#3"/);
    expect(readDependencies("#9; #1", tasks).error).toMatch(/There is no task on line 9 of the tasks box/);
    expect(readDependencies("Plan cutover; Plan cutover", tasks).error).toMatch(/cannot wait on itself/);
    expect(readDependencies("Plan cutover", tasks).error).toMatch(/Write "task; the task it waits on"/);
    expect(readDependencies("Plan cutover; Run cutover; Check", tasks).error).toMatch(/Write "task; the task it waits on"/);
    // Every name after the second is refused, even after an empty one.
    expect(readDependencies("Run cutover; Plan cutover; ; Check", tasks).error).toMatch(/one wait per line/);
    expect(readDependencies("Plan cutover; Run cutover\nRun cutover; #3\n#3; Plan cutover", tasks).error).toBe("These tasks would wait on each other: Plan cutover, Run cutover, #3.");
  });

  it('count "#n" as the lines the admin sees, blank lines included', () => {
    const t = readTasks("\nPlan\n\nCheck\nCheck\nShip", []);
    expect(t.lines).toEqual([2, 4, 5, 6]);
    expect(readDependencies("Ship; #4", t.tasks, t.lines).tasks.map((x) => x.after)).toEqual([[], [], [], [1]]);
    expect(readDependencies("Ship; #3", t.tasks, t.lines).error).toBe('Line 3 of the tasks box is empty ("Ship; #3").');
    expect(readDependencies("Ship; #7", t.tasks, t.lines).error).toMatch(/There is no task on line 7/);
    expect(readDependencies("Ship; Check", t.tasks, t.lines).error).toMatch(/name it by its line in the tasks box, e.g. "#4"/);
  });

  it('name a task titled like "#2" by its line, so saving it again changes nothing', () => {
    const ts = [task("#2"), task("Deploy"), task("Test", { after: [0] })];
    const box = dependenciesAsText(ts);
    expect(box).toBe("Test; #1");
    expect(readDependencies(box, ts).tasks.map((x) => x.after)).toEqual([[], [], [0]]);
  });

  it("find loops, and only loops", () => {
    expect(dependencyLoop([[1], [2], [0]])).toEqual([0, 1, 2]);
    expect(dependencyLoop([[], [0], [0, 1], [2]])).toBeNull();
    expect(dependencyLoop([[1], [], [3], [2]])).toEqual([2, 3]);
  });

  it("keep stored waits only when they point at other tasks of the list and do not loop", () => {
    const stored = [
      { title: "A", after: [1, 1, 0, 7, "x"] },
      { title: "B", owner: "u1" },
    ];
    expect(templateTasks(stored).map((t) => [t.after, t.owner])).toEqual([
      [[1], null],
      [[], "u1"],
    ]);
    // A loop written by hand is not trusted at all.
    expect(templateTasks([{ title: "A", after: [1] }, { title: "B", after: [0] }]).map((t) => t.after)).toEqual([[], []]);
  });

  it("feed the Task Dependency diagram", () => {
    const g = templateGraphInput([{ title: "Go live", offsetDays: 30 }], [task("Plan"), task("Run", { milestone: "Go live", after: [0] })]);
    expect(g).toEqual({
      milestones: [{ id: "m0", title: "Go live", done: false }],
      tasks: [
        { id: "t0", title: "Plan", milestoneId: null, done: false, sortOrder: 0 },
        { id: "t1", title: "Run", milestoneId: "m0", done: false, sortOrder: 1 },
      ],
      links: [{ taskId: "t1", dependsOnId: "t0" }],
    });
  });
});
