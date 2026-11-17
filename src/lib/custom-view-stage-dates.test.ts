// Phase 212: custom view conditions on a change stage's own dates and on Next review on, and the
// release list's Last updated time and Next review on, as the reference's builders offer them.
import { describe, expect, it } from "vitest";
import { CHANGE_CRITERIA, RELEASE_CRITERIA } from "./custom-view-catalogues";
import { conditionProblem, dateSpan, operatorsFor, type Condition } from "./record-criteria";
import { conditionWhere } from "./record-criteria-where";

const clock = { now: new Date("2026-11-17T06:00:00Z"), zone: "Asia/Kolkata", firstWeekday: 1 };
const w = (c: Condition, fields = CHANGE_CRITERIA) => conditionWhere(c, fields, clock);
const uat = (f: unknown) => ({ stage: "uat", scheduledStart: f });

describe("the builders' new columns", () => {
  it("offer the reference's Review, UAT and Release Details on changes, as dates", () => {
    const labels = Object.values(CHANGE_CRITERIA).map((f) => f.label);
    for (const label of ["Next review on", "UAT scheduled start", "UAT scheduled end", "UAT actual start", "UAT actual end", "Release actual start", "Release actual end"]) expect(labels).toContain(label);
    // The Release stage keeps actual dates only (Phase 205).
    expect(labels).not.toContain("Release scheduled start");
    expect(operatorsFor(CHANGE_CRITERIA.uatActualEnd)).toEqual(["is", "isNot", "gt", "lt", "gte", "lte", "between", "notBetween", "isEmpty", "isNotEmpty"]);
  });

  it("offer Last updated time and Next review on on releases", () => {
    expect(RELEASE_CRITERIA.updatedAt.label).toBe("Last updated time");
    expect(operatorsFor(RELEASE_CRITERIA.updatedAt)).not.toContain("isEmpty");
    expect(operatorsFor(RELEASE_CRITERIA.nextReviewAt)).toContain("isEmpty");
    expect(conditionProblem({ field: "nextReviewAt", operator: "is", value: "this_week" }, RELEASE_CRITERIA, {})).toBeNull();
  });
});

describe("a stage's date as a filter", () => {
  const today = dateSpan("today", clock)!;

  it("finds the change whose stage row holds the date", () => {
    expect(w({ field: "uatScheduledStart", operator: "is", value: "today" })).toEqual({ stageSchedules: { some: uat({ gte: today.start, lt: today.end }) } });
    expect(w({ field: "uatScheduledStart", operator: "gt", value: "today" })).toEqual({ stageSchedules: { some: uat({ gte: today.end }) } });
    expect(w({ field: "releaseActualEnd", operator: "lte", value: "today" })).toEqual({ stageSchedules: { some: { stage: "release", actualEnd: { lt: today.end } } } });
  });

  it("counts a change without the stage's row as having no date", () => {
    expect(w({ field: "uatScheduledStart", operator: "isEmpty" })).toEqual({ stageSchedules: { none: uat({ not: null }) } });
    expect(w({ field: "uatScheduledStart", operator: "isNotEmpty" })).toEqual({ stageSchedules: { some: uat({ not: null }) } });
    // "Is not" and "not between" keep changes with no date, as on the change's own dates.
    expect(w({ field: "uatScheduledStart", operator: "isNot", value: "today" })).toEqual({ stageSchedules: { none: uat({ gte: today.start, lt: today.end }) } });
    const a = dateSpan("2026-11-01", clock)!;
    const b = dateSpan("2026-11-05", clock)!;
    expect(w({ field: "uatScheduledStart", operator: "notBetween", value: ["2026-11-05", "2026-11-01"] })).toEqual({ stageSchedules: { none: uat({ gte: a.start, lt: b.end }) } });
    expect(w({ field: "uatScheduledStart", operator: "between", value: ["2026-11-01", "2026-11-05"] })).toEqual({ stageSchedules: { some: uat({ gte: a.start, lt: b.end }) } });
  });

  it("leaves the record's own dates as they were", () => {
    expect(w({ field: "nextReviewAt", operator: "isNotEmpty" })).toEqual({ NOT: { nextReviewAt: null } });
    expect(w({ field: "nextReviewAt", operator: "isNot", value: "today" })).toEqual({ OR: [{ NOT: { nextReviewAt: { gte: today.start, lt: today.end } } }, { nextReviewAt: null }] });
    expect(w({ field: "updatedAt", operator: "gte", value: "today" }, RELEASE_CRITERIA)).toEqual({ updatedAt: { gte: today.start } });
  });
});
