// Phase 205: a change stage's own schedule: UAT's four dates, the Release stage's actual ones.
import { describe, expect, it } from "vitest";
import { changeScheduleFields, hasChangeStageSchedule, onlyStageDates } from "@/lib/changes/stage-schedule";
import { EMPTY_SCHEDULE, scheduleChanges } from "@/lib/releases/stage-schedule";

const at = (s: string) => new Date(s);

describe("a change's stage schedules", () => {
  it("are UAT's four dates and the Release stage's actual ones, as in the reference", () => {
    expect(changeScheduleFields("uat").map((f) => f.label)).toEqual(["Scheduled start", "Scheduled end", "Actual start", "Actual end"]);
    expect(changeScheduleFields("release").map((f) => f.label)).toEqual(["Actual start", "Actual end"]);
    expect(["submission", "planning", "cab", "implementation", "review", "close", "toString"].some(hasChangeStageSchedule)).toBe(false);
    expect(["uat", "release"].every(hasChangeStageSchedule)).toBe(true);
  });

  it("keep only the stage's own dates", () => {
    const all = { scheduledStart: at("2031-09-01T09:00:00Z"), scheduledEnd: at("2031-09-02T09:00:00Z"), actualStart: at("2031-09-01T10:00:00Z"), actualEnd: at("2031-09-01T12:00:00Z") };
    expect(onlyStageDates("uat", all)).toEqual(all);
    expect(onlyStageDates("release", all)).toEqual({ ...EMPTY_SCHEDULE, actualStart: all.actualStart, actualEnd: all.actualEnd });
  });

  it("are named for the change's stage in the history", () => {
    expect(scheduleChanges("release", EMPTY_SCHEDULE, { ...EMPTY_SCHEDULE, actualStart: at("2031-09-01T10:00:00Z") }, "Release")).toEqual([
      { field: "release.actualStart", label: "Release actual start", from: null, to: "2031-09-01T10:00:00.000Z" },
    ]);
  });
});
