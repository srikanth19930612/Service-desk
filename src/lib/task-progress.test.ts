// Phase 187: a task's Progress on its page, worded as the reference words it.
import { describe, expect, it } from "vitest";
import { dayIsOver, endOfDay, spanText, startOfDay, taskPageProgress, taskProgress } from "./tasks/progress";

const at = (s: string) => new Date(s);

describe("a task's progress", () => {
  it("counts days, hours and minutes, leaving out the parts that are 0", () => {
    expect(spanText(12 * 1440 + 5 * 60 + 57)).toBe("12 days 5 hrs 57 mins");
    expect(spanText(1440 + 1)).toBe("1 day 1 min");
    expect(spanText(60)).toBe("1 hr");
    expect(spanText(2)).toBe("2 mins");
  });

  it("is ahead of the scheduled end, or a delay past it", () => {
    const end = at("2026-11-20T10:00:00Z");
    expect(taskProgress(end, at("2026-11-15T09:30:00Z"))).toEqual({ text: "5 days 30 mins ahead", late: false });
    expect(taskProgress(end, at("2026-11-21T11:00:00Z"))).toEqual({ text: "1 day 1 hr delay", late: true });
    expect(taskProgress(end, at("2026-11-20T10:00:40Z"))).toEqual({ text: "On schedule", late: false });
  });

  it("says when there is no end, open or done", () => {
    expect(taskProgress(null, at("2026-11-15T00:00:00Z"))).toEqual({ text: "No due date set", late: false });
    expect(taskProgress(undefined, at("2026-11-15T00:00:00Z"), at("2026-11-14T00:00:00Z"))).toEqual({ text: "No due date set", late: false });
  });

  it("reads a project task's due date as the whole day, where the person is", () => {
    const due = at("2026-11-20T00:00:00Z");
    expect(endOfDay(due, "Asia/Kolkata").toISOString()).toBe("2026-11-20T18:30:00.000Z");
    expect(endOfDay(due, "America/New_York").toISOString()).toBe("2026-11-21T05:00:00.000Z");
    const open = { status: "OPEN", dueDate: due, actualEnd: null, updatedAt: at("2026-11-01T00:00:00Z") };
    // 10:00 in Kolkata on the due day: still ahead, not a delay.
    expect(taskPageProgress("project", open, at("2026-11-20T04:30:00Z"), "Asia/Kolkata")).toEqual({ text: "14 hrs ahead", late: false });
    expect(taskPageProgress("project", open, at("2026-11-21T19:30:00Z"), "Asia/Kolkata")).toEqual({ text: "1 day 1 hr delay", late: true });
    // 20:00 in New York the evening before: a day ahead, not late.
    expect(taskPageProgress("project", { ...open, status: "COMPLETED", actualEnd: at("2026-11-20T01:00:00Z") }, at("2026-11-30T00:00:00Z"), "America/New_York")).toEqual({
      text: "1 day 4 hrs ahead",
      late: false,
    });
  });

  it("begins and ends a calendar day where the person is (Phase 411)", () => {
    const due = at("2026-12-23T00:00:00Z");
    expect(startOfDay(due, "Asia/Kolkata").toISOString()).toBe("2026-12-22T18:30:00.000Z");
    expect(startOfDay(due, "America/New_York").toISOString()).toBe("2026-12-23T05:00:00.000Z");
    // Over from the next midnight there, not a second before.
    expect([at("2026-12-23T18:29:59Z"), at("2026-12-23T18:30:00Z")].map((now) => dayIsOver(due, now, "Asia/Kolkata"))).toEqual([false, true]);
    expect([at("2026-12-24T04:59:59Z"), at("2026-12-24T05:00:00Z")].map((now) => dayIsOver(due, now, "America/New_York"))).toEqual([false, true]);
    // The day the clocks go back in New York has 25 hours.
    expect(endOfDay(at("2026-11-01T00:00:00Z"), "America/New_York").getTime() - startOfDay(at("2026-11-01T00:00:00Z"), "America/New_York").getTime()).toBe(25 * 3_600_000);
  });

  it("measures request and work tasks to their scheduled end, else their due date", () => {
    const base = { status: "OPEN", actualEnd: null, completedAt: null, updatedAt: at("2026-11-01T00:00:00Z") };
    const now = at("2026-11-15T12:00:00Z");
    expect(taskPageProgress("request", { ...base, scheduledEnd: at("2026-11-15T10:00:00Z"), dueAt: at("2026-11-16T12:00:00Z") }, now, "UTC").text).toBe("2 hrs delay");
    expect(taskPageProgress("work", { ...base, scheduledEnd: null, dueAt: at("2026-11-16T12:00:00Z") }, now, "UTC").text).toBe("1 day ahead");
    expect(taskPageProgress("request", { ...base, scheduledEnd: null, dueAt: null }, now, "UTC").text).toBe("No due date set");
  });

  it("does not let a closed task without an end keep ageing", () => {
    const canceled = { status: "CANCELED", scheduledEnd: at("2026-11-01T00:00:00Z"), dueAt: null, actualEnd: null, completedAt: null, updatedAt: at("2026-11-02T00:00:00Z") };
    expect(taskPageProgress("request", canceled, at("2026-11-15T00:00:00Z"), "UTC")).toEqual({ text: "1 day delay", late: true });
    expect(taskPageProgress("request", canceled, at("2026-12-15T00:00:00Z"), "UTC")).toEqual({ text: "1 day delay", late: true });
    expect(taskPageProgress("work", { ...canceled, status: "COMPLETED", completedAt: at("2026-10-31T00:00:00Z") }, at("2026-12-15T00:00:00Z"), "UTC").text).toBe("1 day ahead");
  });

  it("measures a finished task at its actual end, not today", () => {
    const end = at("2026-11-10T00:00:00Z");
    expect(taskProgress(end, at("2026-11-30T00:00:00Z"), at("2026-11-09T22:00:00Z"))).toEqual({ text: "2 hrs ahead", late: false });
    expect(taskProgress(end, at("2026-11-30T00:00:00Z"), at("2026-11-12T00:00:00Z"))).toEqual({ text: "2 days delay", late: true });
  });
});
