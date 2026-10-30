import { describe, expect, it } from "vitest";
import { readTaskBase } from "./fields";
import { copyLayoutName, DEFAULT_TASK_LAYOUT, fieldsOf, parseTaskLayout, PROJECT_TASK_FIELD, projectTaskLayout, taskFieldsInBlock, taskLayoutFromForm, taskPlacedCustomKeys } from "./layout";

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

describe("copying a layout", () => {
  it("names the copy after its source, numbering it when that name is taken", () => {
    expect(copyLayoutName("Field work", [])).toBe("Field work copy");
    expect(copyLayoutName("Field work", ["field work COPY"])).toBe("Field work copy 2");
    expect(copyLayoutName("Field work", ["Field work copy", "Field work copy 2"])).toBe("Field work copy 3");
    expect(copyLayoutName("x".repeat(120), []).length).toBeLessThanOrEqual(100);
  });
});

describe("a project task's form", () => {
  it("shows its own fields for the dates, progress and estimate, and has no scheduled end", () => {
    expect(Object.keys(PROJECT_TASK_FIELD)).toEqual(["dueAt", "scheduledStart", "percentComplete", "effort"]);
    expect(PROJECT_TASK_FIELD.effort).toEqual({ name: "estimatedHours", label: "Estimated hours" });
    const fields = fieldsOf(projectTaskLayout(DEFAULT_TASK_LAYOUT));
    expect(fields).not.toContain("scheduledEnd");
    expect(fields).toEqual(fieldsOf(DEFAULT_TASK_LAYOUT).filter((f) => f !== "scheduledEnd"));
  });
});

describe("additional fields in a task layout", () => {
  const defs = [{ key: "cost_centre" }, { key: "room" }];

  it("may be placed on their own, once each; the rest stay in the block", () => {
    const l = parseTaskLayout({ sections: [{ title: "Work", fields: ["cf.cost_centre", "ownerId", "cf.cost_centre", "cf.Bad!"] }, { title: "", fields: ["additional"] }] })!;
    expect(l.sections[0].fields).toEqual(["title", "cf.cost_centre", "ownerId"]);
    expect(taskPlacedCustomKeys(l)).toEqual(["cost_centre"]);
    expect(taskFieldsInBlock(defs, l)).toEqual([{ key: "room" }]);
  });

  it("reads the Setup rows: a field with no section stays in the block", () => {
    const form: Record<string, string> = { "section_cf.cost_centre": "1", "order_cf.cost_centre": "1", "section_cf.room": "", section_ownerId: "1", order_ownerId: "2", section_additional: "2" };
    const l = taskLayoutFromForm((n) => form[n] ?? null, ["cost_centre", "room"]);
    expect(l.sections[0].fields).toEqual(["title", "cf.cost_centre", "ownerId"]);
    expect(fieldsOf(l)).toContain("additional");
    expect(taskPlacedCustomKeys(l)).toEqual(["cost_centre"]);
  });
});

