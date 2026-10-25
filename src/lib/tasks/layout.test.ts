import { describe, expect, it } from "vitest";
import { readTaskBase } from "./fields";
import { DEFAULT_TASK_LAYOUT, fieldsOf, parseTaskLayout, taskLayoutFromForm } from "./layout";

describe("task layouts", () => {
  it("are today's forms by default", () => {
    expect(fieldsOf(DEFAULT_TASK_LAYOUT)).toEqual([
      "title", "ownerId", "taskTypeId", "dueAt", "description",
      "priorityId", "groupId", "scheduledStart", "scheduledEnd", "actualStart", "actualEnd", "effort", "percentComplete", "additionalCost", "notifyBefore", "notifyBeforeEnd",
      "additional",
    ]);
  });

  it("keep known fields once, with Title always first, in at most four sections", () => {
    const l = parseTaskLayout({ sections: [{ title: " Main ", fields: ["priorityId", "title", "nope"] }, { title: "B", fields: ["priorityId", "groupId"] }, {}, {}, { fields: ["dueAt"] }] })!;
    expect(l.sections).toHaveLength(4);
    expect(l.sections[0]).toEqual({ title: "Main", fields: ["title", "priorityId"] });
    expect(l.sections[1]).toEqual({ title: "B", fields: ["groupId"] });
    expect(fieldsOf(l)).not.toContain("dueAt");
    expect(parseTaskLayout({ sections: [] })!.sections).toEqual([{ title: "", fields: ["title"] }]);
    expect(parseTaskLayout("junk")).toBeNull();
  });

  it("read the Setup form: section, order, titles, and fields not shown", () => {
    const form: Record<string, string> = {
      title_1: "Work",
      title_2: "Who",
      section_priorityId: "1",
      order_priorityId: "1",
      section_description: "",
      section_groupId: "2",
      section_ownerId: "2",
      order_ownerId: "1",
      order_groupId: "2",
    };
    const l = taskLayoutFromForm((n) => form[n] ?? null);
    expect(l.sections).toEqual([
      { title: "Work", fields: ["title", "priorityId"] },
      { title: "Who", fields: ["ownerId", "groupId"] },
    ]);
  });
});

describe("saving a task form", () => {
  it("reads only the task fields the form showed", () => {
    const fd = new FormData();
    fd.set("title", "Swap the toner");
    fd.set("ownerId", "");
    fd.set("dueAt", "2026-11-01T10:00");
    expect(readTaskBase(fd, (v) => `due ${v}`)).toEqual({ title: "Swap the toner", ownerId: null, dueAt: "due 2026-11-01T10:00" });
    const desc = new FormData();
    desc.set("description", "   ");
    expect(readTaskBase(desc)).toEqual({ description: null });
  });
});
