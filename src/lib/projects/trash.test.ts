// Phase 190: the Trashed milestones view's periods and the purge's cut-off (pure).
import { describe, expect, it } from "vitest";
import { MILESTONE_TRASH_DAYS, TRASH_PERIODS, trashCutoff, trashPeriodOf, trashRange } from "./trash";

const DAY = 86_400_000;

describe("the milestone trash", () => {
  it("offers the reference's periods, All first", () => {
    expect(Object.values(TRASH_PERIODS)).toEqual(["All", "Last 24 hours", "This week", "Last week"]);
    expect(trashPeriodOf("last_week")).toBe("last_week");
    expect(trashPeriodOf("last_year")).toBe("all");
    expect(trashPeriodOf(undefined)).toBe("all");
  });

  it("turns a period into when the milestones went, in the viewer's zone and week", () => {
    // Wednesday 11 November 2026, noon UTC.
    const now = new Date("2026-11-11T12:00:00Z");
    expect(trashRange("all", now, "UTC", 1)).toBeNull();
    expect(trashRange("last_24_hours", now, "UTC", 1)).toEqual({ gte: new Date("2026-11-10T12:00:00Z"), lt: now });
    expect(trashRange("this_week", now, "UTC", 1)).toEqual({ gte: new Date("2026-11-09T00:00:00Z"), lt: new Date("2026-11-16T00:00:00Z") });
    expect(trashRange("last_week", now, "UTC", 1)).toEqual({ gte: new Date("2026-11-02T00:00:00Z"), lt: new Date("2026-11-09T00:00:00Z") });
    // Weeks from Sunday, in Kolkata (UTC+5:30): this week began on Sunday the 8th, local midnight.
    expect(trashRange("this_week", now, "Asia/Kolkata", 7)).toEqual({ gte: new Date("2026-11-07T18:30:00Z"), lt: new Date("2026-11-14T18:30:00Z") });
  });

  it("deletes for good what went more than 30 days ago", () => {
    const now = new Date("2026-11-11T12:00:00Z");
    expect(MILESTONE_TRASH_DAYS).toBe(30);
    expect(trashCutoff(now)).toEqual(new Date(now.getTime() - 30 * DAY));
  });
});
