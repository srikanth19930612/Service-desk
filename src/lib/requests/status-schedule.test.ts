import { describe, expect, it } from "vitest";
import { suggestedFcr } from "@/components/status-scheduler-fields";
import { readStatusSchedule } from "./status-schedule";

const now = new Date("2026-11-07T10:00:00Z");

describe("reading the Status Scheduler", () => {
  it("is nothing unless Schedule status change is ticked", () => {
    expect(readStatusSchedule({ on: null, statusId: "s1", at: "2026-11-08T09:00" }, "UTC", now)).toEqual({ ok: true, value: null });
  });

  it("reads the To status and the On time in the person's own zone", () => {
    expect(readStatusSchedule({ on: "on", statusId: "s1", at: "2026-11-08T09:00" }, "Asia/Kolkata", now)).toEqual({ ok: true, value: { statusId: "s1", runAt: new Date("2026-11-08T03:30:00Z") } });
  });

  it("asks for both, and for a time still to come", () => {
    expect(readStatusSchedule({ on: "on", statusId: "", at: "" }, "UTC", now)).toEqual({
      ok: false,
      fieldErrors: { scheduleStatusId: ["Choose the status to change to."], scheduleAt: ["Pick when the status changes."] },
    });
    expect(readStatusSchedule({ on: "on", statusId: "s1", at: "2026-11-07T09:59" }, "UTC", now)).toEqual({ ok: false, fieldErrors: { scheduleAt: ["Pick a time in the future."] } });
    expect(readStatusSchedule({ on: "on", statusId: "s1", at: "not a date" }, "UTC", now)).toEqual({ ok: false, fieldErrors: { scheduleAt: ["Pick when the status changes."] } });
  });
});

describe("First Call Resolution, as first ticked", () => {
  it("is ticked only for a request never reopened or reassigned", () => {
    const none = { reopenCount: 0, technicianReassignCount: 0, groupReassignCount: 0 };
    expect([suggestedFcr(none), suggestedFcr({ ...none, reopenCount: 1 }), suggestedFcr({ ...none, technicianReassignCount: 2 }), suggestedFcr({ ...none, groupReassignCount: 1 })]).toEqual([true, false, false, false]);
  });
});
