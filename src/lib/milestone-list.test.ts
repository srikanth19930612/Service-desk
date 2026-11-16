// Phase 176: the Milestones tab's views and schedule notes.
import { describe, expect, it } from "vitest";
import {
  bulkMessage,
  inMilestoneView,
  isMilestoneOp,
  isMilestoneView,
  MILESTONE_SORT_COLUMNS,
  MILESTONE_VIEWS,
  milestoneBucket,
  milestoneDelay,
  milestonePage,
  milestoneSortOf,
  scheduleNote,
  sortMilestones,
  type SortableMilestone,
} from "./projects/milestone-list";

const d = (s: string) => new Date(s);
const today = "2026-11-14";
const zone = "Asia/Kolkata";

describe("milestone views", () => {
  it("are the reference's", () => {
    expect(Object.values(MILESTONE_VIEWS)).toEqual(["All milestones", "On track", "Overdue", "Completed on time", "Completed with delay"]);
    expect(isMilestoneView("overdue")).toBe(true);
    expect(["trash", "toString", "", undefined].some(isMilestoneView)).toBe(false);
  });

  it("put an open milestone on track until the day after its schedule end", () => {
    const open = (due: string | null) => ({ done: false, dueDate: due ? d(`${due}T00:00:00Z`) : null, actualEnd: null });
    expect(milestoneBucket(open("2026-11-14"), today, zone)).toBe("onTrack"); // due today
    expect(milestoneBucket(open("2026-11-13"), today, zone)).toBe("overdue");
    expect(milestoneBucket(open(null), today, zone)).toBe("onTrack");
    expect(milestoneDelay(open("2026-11-12"), today, zone)).toBe(2);
    expect(milestoneDelay(open(null), today, zone)).toBeNull();
  });

  it("call a completed milestone late when it ended, in the desk's zone, after the day it was due", () => {
    const due = d("2026-11-10T00:00:00Z");
    // 21:00 UTC on the 10th is the 11th in India: one day late.
    expect(milestoneBucket({ done: true, dueDate: due, actualEnd: d("2026-11-10T21:00:00Z") }, today, zone)).toBe("completedLate");
    expect(milestoneDelay({ done: true, dueDate: due, actualEnd: d("2026-11-10T21:00:00Z") }, today, zone)).toBe(1);
    expect(milestoneBucket({ done: true, dueDate: due, actualEnd: d("2026-11-10T10:00:00Z") }, today, zone)).toBe("completedOnTime");
    // Completed before actual ends were recorded: on time, as the Summary tab counts it.
    expect(milestoneBucket({ done: true, dueDate: due, actualEnd: null }, today, zone)).toBe("completedOnTime");
    // A completed milestone does not grow later as the days pass.
    expect(milestoneDelay({ done: true, dueDate: due, actualEnd: d("2026-11-12T05:00:00Z") }, "2027-01-01", zone)).toBe(2);
  });

  it("match a view, All matching everything", () => {
    const late = { done: false, dueDate: d("2026-11-01T00:00:00Z"), actualEnd: null };
    expect(inMilestoneView("all", late, today, zone)).toBe(true);
    expect(inMilestoneView("overdue", late, today, zone)).toBe(true);
    expect(inMilestoneView("onTrack", late, today, zone)).toBe(false);
  });

  it("note the schedule under the end date", () => {
    expect(scheduleNote({ done: false, dueDate: d("2026-11-20T00:00:00Z"), actualEnd: null }, today, zone)).toEqual({ text: "On schedule", late: false });
    expect(scheduleNote({ done: false, dueDate: d("2026-11-13T00:00:00Z"), actualEnd: null }, today, zone)).toEqual({ text: "1 day delay", late: true });
    expect(scheduleNote({ done: false, dueDate: d("2026-11-12T00:00:00Z"), actualEnd: null }, today, zone)).toEqual({ text: "2 days delay", late: true });
    expect(scheduleNote({ done: false, dueDate: null, actualEnd: null }, today, zone)).toBeNull();
  });
});

describe("the bulk actions", () => {
  it("are four, and say what they did", () => {
    expect(["close", "pickup", "assign", "delete"].every(isMilestoneOp)).toBe(true);
    expect(isMilestoneOp("trash")).toBe(false);
    expect(bulkMessage("close", 2, 0)).toBe("2 milestone(s) closed.");
    expect(bulkMessage("pickup", 1, 1, "You cannot change that milestone.")).toBe("1 milestone(s) picked up. 1 could not be picked up: You cannot change that milestone.");
    // Phase 190: Delete moves them to the project's trash.
    expect(bulkMessage("delete", 0, 2)).toBe("0 milestone(s) moved to the trash. 2 could not be moved to the trash.");
  });
});

// Phase 191: the Table settings of the Milestones tab.
const ms = (title: string, extra: Partial<SortableMilestone> = {}): SortableMilestone => ({
  title,
  status: { name: "Open", sortOrder: 1 },
  priority: null,
  owner: null,
  createdBy: null,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  startDate: null,
  dueDate: null,
  actualStart: null,
  actualEnd: null,
  projectedEnd: null,
  estimatedHours: null,
  actualHours: null,
  ...extra,
});
const titles = (rows: SortableMilestone[]) => rows.map((m) => m.title);

describe("the milestone sorts", () => {
  it("offer the reference's columns that have a field here", () => {
    expect(Object.values(MILESTONE_SORT_COLUMNS).map((c) => c.label)).toEqual([
      "Title",
      "Status",
      "Priority",
      "Owned by",
      "Created time",
      "Created by",
      "Schedule start",
      "Schedule end",
      "Actual start",
      "Actual end",
      "Projected end",
      "Estimated hours",
      "Actual hours",
    ]);
    expect(milestoneSortOf("createdBy")).toBe("createdBy");
    expect(milestoneSortOf("order")).toBeNull();
    expect(milestoneSortOf("constructor")).toBeNull();
  });

  it("sort either way, empty values last both ways, ties in the milestone order", () => {
    const rows = [ms("beta", { estimatedHours: 5 }), ms("Alpha"), ms("gamma", { estimatedHours: 2 }), ms("delta", { estimatedHours: 5 })];
    expect(titles(sortMilestones(rows, "title"))).toEqual(["Alpha", "beta", "delta", "gamma"]);
    expect(titles(sortMilestones(rows, "title", true))).toEqual(["gamma", "delta", "beta", "Alpha"]);
    expect(titles(sortMilestones(rows, "estimatedHours"))).toEqual(["gamma", "beta", "delta", "Alpha"]);
    expect(titles(sortMilestones(rows, "estimatedHours", true))).toEqual(["beta", "delta", "gamma", "Alpha"]);
    // The rows themselves are left as they were.
    expect(titles(rows)).toEqual(["beta", "Alpha", "gamma", "delta"]);
  });

  it("sort status and priority by their own order, people by name, dates by time", () => {
    const rows = [
      ms("a", { status: { name: "Closed", sortOrder: 5 }, priority: { name: "Low", sortOrder: 3 }, createdBy: { name: "zoe" }, dueDate: new Date("2026-12-01") }),
      ms("b", { status: { name: "Open", sortOrder: 1 }, priority: { name: "High", sortOrder: 1 }, createdBy: { name: "Adam" }, dueDate: new Date("2026-11-20") }),
      ms("c", { status: { name: "On hold", sortOrder: 3 } }),
    ];
    expect(titles(sortMilestones(rows, "status"))).toEqual(["b", "c", "a"]);
    expect(titles(sortMilestones(rows, "priority"))).toEqual(["b", "a", "c"]);
    expect(titles(sortMilestones(rows, "createdBy"))).toEqual(["b", "a", "c"]);
    expect(titles(sortMilestones(rows, "scheduleEnd", true))).toEqual(["a", "b", "c"]);
  });

  it("keep the page asked for between the first and the last", () => {
    expect(milestonePage("2", 30, 25)).toBe(2);
    expect(milestonePage("9", 30, 25)).toBe(2);
    expect(milestonePage("0", 30, 25)).toBe(1);
    expect(milestonePage("x", 0, 25)).toBe(1);
  });
});
