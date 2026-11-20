// Phase 230: the worklog timer as the request's Properties and the request list show it.
import { describe, expect, it } from "vitest";
import { DEFAULT_PANEL_PROPERTIES, PANEL_PROPERTIES } from "@/lib/request-layout";
import { LIST_COLUMNS } from "./list-columns";
import { elapsedText, taskProgress, workingOf, workingText } from "./worklog-timer";

describe("the worklog timer and the tasks done", () => {
  it("say who is working on the request, worded for the person looking", () => {
    expect(workingText(false, 0)).toBe("No one is working on this request");
    expect(workingText(true, 0)).toBe("I am working on this request");
    expect(workingText(false, 1)).toBe("1 technician is working on this request");
    expect(workingText(false, 3)).toBe("3 technicians are working on this request");
    expect(workingText(true, 1)).toBe("I and one other technician are working on this request");
    expect(workingText(true, 2)).toBe("I and 2 other technicians are working on this request");
    // Phase 235: and on a task.
    expect(workingText(true, 0, "task")).toBe("I am working on this task");
    expect(workingText(false, 3, "task")).toBe("3 technicians are working on this task");
  });

  it("count each technician once, the viewer apart", () => {
    expect(workingOf([], "me")).toEqual({ mine: false, others: 0, count: 0 });
    expect(workingOf(["me"], "me")).toEqual({ mine: true, others: 0, count: 1 });
    expect(workingOf(["ann", "me", "ann", "zed"], "me")).toEqual({ mine: true, others: 2, count: 3 });
    expect(workingOf(["ann", "zed"], "me")).toEqual({ mine: false, others: 2, count: 2 });
  });

  it("show how long a timer has run", () => {
    expect(elapsedText(1)).toBe("00h 01m");
    expect(elapsedText(65)).toBe("01h 05m");
    expect(elapsedText(750.9)).toBe("12h 30m");
    expect(elapsedText(-3)).toBe("00h 00m");
  });

  it("show the tasks completed of all, none without tasks", () => {
    expect(taskProgress(0, 0)).toBeNull();
    expect(taskProgress(0, 2)).toEqual({ done: 0, total: 2, percent: 0 });
    expect(taskProgress(1, 3)).toEqual({ done: 1, total: 3, percent: 33 });
    expect(taskProgress(3, 3)).toEqual({ done: 3, total: 3, percent: 100 });
    expect(taskProgress(5, 3)).toEqual({ done: 3, total: 3, percent: 100 });
  });

  it("are a property of the panel after Due by, shown by default, and columns of the list, off", () => {
    const keys = PANEL_PROPERTIES.map(([k]) => k as string);
    expect(keys.indexOf("worklogTimer")).toBe(keys.indexOf("dueBy") + 1);
    expect(DEFAULT_PANEL_PROPERTIES).toContain("worklogTimer");
    for (const key of ["tasks", "worklogTimer"]) expect(LIST_COLUMNS.find((c) => c.key === key)?.default).toBe(false);
    expect(LIST_COLUMNS.find((c) => c.key === "worklogTimer")?.label).toBe("Worklog timer");
  });
});
