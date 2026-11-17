// Phase 202: a release stage's own schedule: which stages have one, the checks, and the history lines.
import { describe, expect, it } from "vitest";
import { EMPTY_SCHEDULE, hasStageSchedule, SCHEDULE_FIELDS, SCHEDULED_STAGES, scheduleChanges, scheduleProblems } from "@/lib/releases/stage-schedule";

const at = (s: string) => new Date(s);

describe("the stages with a schedule of their own", () => {
  it("are Development to Review, as in the reference (not Submission, Planning or Closure)", () => {
    expect(SCHEDULED_STAGES).toEqual(["development", "testing", "uat", "deployment", "training", "review"]);
    expect(["submission", "planning", "closure", "mars"].some(hasStageSchedule)).toBe(false);
    expect(SCHEDULE_FIELDS.map((f) => f.label)).toEqual(["Scheduled start", "Scheduled end", "Actual start", "Actual end"]);
  });
});

describe("a schedule's checks", () => {
  it("take any dates, or none", () => {
    expect(scheduleProblems(EMPTY_SCHEDULE)).toBeNull();
    expect(scheduleProblems({ ...EMPTY_SCHEDULE, scheduledEnd: at("2031-09-02T10:00:00Z"), actualStart: at("2031-09-01T10:00:00Z") })).toBeNull();
  });

  it("want each end after its start", () => {
    expect(scheduleProblems({ scheduledStart: at("2031-09-02T10:00:00Z"), scheduledEnd: at("2031-09-02T10:00:00Z"), actualStart: at("2031-09-03T10:00:00Z"), actualEnd: at("2031-09-01T10:00:00Z") })).toEqual({
      scheduledEnd: ["The scheduled end must be after the scheduled start."],
      actualEnd: ["The actual end must be after the actual start."],
    });
  });

  it("refuse a date that could not be read", () => {
    expect(scheduleProblems({ ...EMPTY_SCHEDULE, actualStart: new Date(Number.NaN), scheduledEnd: at("2031-09-01T10:00:00Z") })).toEqual({ actualStart: ["Enter a date and time."] });
  });
});

describe("the history's lines", () => {
  it("name the stage and the date that changed, from and to", () => {
    const before = { ...EMPTY_SCHEDULE, scheduledStart: at("2031-09-01T09:00:00Z") };
    const after = { ...before, scheduledEnd: at("2031-09-05T17:00:00Z"), scheduledStart: null };
    expect(scheduleChanges("uat", before, after)).toEqual([
      { field: "uat.scheduledStart", label: "UAT scheduled start", from: "2031-09-01T09:00:00.000Z", to: null },
      { field: "uat.scheduledEnd", label: "UAT scheduled end", from: null, to: "2031-09-05T17:00:00.000Z" },
    ]);
    expect(scheduleChanges("testing", before, { ...before })).toEqual([]);
  });
});
