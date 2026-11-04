import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { activityView, createdRange, queueColumns, sortQueue, TIME_RANGES, type QueueItem, type TimeRange } from "./activity-queue";

const zone = "Asia/Kolkata";
// The reference read on Tuesday 3 November 2026 at 19:51, weeks starting on Sunday.
const now = DateTime.fromISO("2026-11-03T19:51:00", { zone });
const day = (d: Date) => DateTime.fromJSDate(d, { zone }).toFormat("LLL d, yyyy");

describe("the time filter", () => {
  it("gives the reference's ranges", () => {
    // The reference's tooltips: "Activities created during <from> to <to>" (both days included).
    const oracle: Record<Exclude<TimeRange, "last_24_hours">, string> = {
      last_30_days: "Oct 4, 2026 – Nov 3, 2026",
      this_week: "Nov 1, 2026 – Nov 7, 2026",
      last_week: "Oct 25, 2026 – Oct 31, 2026",
      last_90_days: "Aug 5, 2026 – Nov 3, 2026",
      this_month: "Nov 1, 2026 – Nov 30, 2026",
      this_quarter: "Oct 1, 2026 – Dec 31, 2026",
      last_quarter: "Jul 1, 2026 – Sep 30, 2026",
      this_year: "Jan 1, 2026 – Dec 31, 2026",
      last_year: "Jan 1, 2025 – Dec 31, 2025",
      last_365_days: "Nov 3, 2025 – Nov 3, 2026",
    };
    for (const [key, want] of Object.entries(oracle)) {
      const { from, to } = createdRange(key as TimeRange, now, 7);
      expect([key, `${day(from)} – ${day(new Date(to.getTime() - 1))}`]).toEqual([key, want]);
    }
    expect(Object.keys(TIME_RANGES)).toHaveLength(11);
  });

  it("counts the last 24 hours to the minute and follows the first weekday", () => {
    const { from, to } = createdRange("last_24_hours", now, 7);
    expect([from.toISOString(), to.toISOString()]).toEqual(["2026-11-02T14:21:00.000Z", "2026-11-03T14:21:00.000Z"]);
    // Weeks from Monday: Monday 2 November to Sunday 8 November.
    const week = createdRange("this_week", now, 1);
    expect(`${day(week.from)} – ${day(new Date(week.to.getTime() - 1))}`).toBe("Nov 2, 2026 – Nov 8, 2026");
  });
});

describe("views", () => {
  it("defaults to my pending activities and keeps the old link names", () => {
    expect([activityView(undefined), activityView("nonsense"), activityView("mine-any"), activityView("group")]).toEqual(["mine", "mine", "mine-all", "group"]);
  });
});

const item = (over: Partial<QueueItem>): QueueItem => ({
  key: over.title ?? "x",
  kind: "task",
  number: null,
  ref: "",
  title: "x",
  href: "/",
  record: null,
  module: "General",
  cardLabel: "General Task",
  createdBy: "System",
  createdAt: new Date("2026-11-01T00:00:00Z"),
  dueAt: null,
  overdue: false,
  status: "Open",
  statusLabel: "Open",
  statusColor: null,
  done: false,
  priority: null,
  owner: null,
  group: null,
  site: null,
  scheduledStart: null,
  scheduledEnd: null,
  ...over,
});

describe("sorting", () => {
  const high = { name: "High", color: "#d03b3b", sortOrder: 3 };
  const low = { name: "Low", color: "#0ca30c", sortOrder: 1 };
  const rows = [
    item({ title: "b", priority: low, createdAt: new Date("2026-11-02T00:00:00Z"), dueAt: new Date("2026-11-05T00:00:00Z") }),
    item({ title: "A", priority: high, createdAt: new Date("2026-11-03T00:00:00Z") }),
    item({ title: "c", createdAt: new Date("2026-11-01T00:00:00Z"), dueAt: new Date("2026-11-04T00:00:00Z") }),
  ];
  const titles = (r: QueueItem[]) => r.map((i) => i.title);

  it("sorts by any column, blanks last either way", () => {
    expect(titles(sortQueue(rows, "created", "desc"))).toEqual(["A", "b", "c"]);
    expect(titles(sortQueue(rows, "subject", "asc"))).toEqual(["A", "b", "c"]);
    expect(titles(sortQueue(rows, "due", "asc"))).toEqual(["c", "b", "A"]);
    expect(titles(sortQueue(rows, "due", "desc"))).toEqual(["b", "c", "A"]);
    expect(titles(sortQueue(rows, "priority", "desc"))).toEqual(["A", "b", "c"]);
  });
});

describe("board columns", () => {
  const lists = {
    statuses: [
      { name: "Open", color: "#2a78d6" },
      { name: "Closed", color: "#0ca30c" },
      { name: "In Progress", color: null },
    ],
    priorities: [
      { name: "Low", color: "#0ca30c" },
      { name: "High", color: "#d03b3b" },
    ],
  };
  const rows = [
    item({ title: "req", kind: "request", module: "Request", status: "Open", owner: "Zoe", priority: { name: "High", color: "#d03b3b", sortOrder: 3 } }),
    item({ title: "done", status: "Closed", statusLabel: "Completed", owner: "Amir" }),
    item({ title: "ms", module: "Milestone", status: "Open" }),
  ];
  const shape = (by: Parameters<typeof queueColumns>[1]) => queueColumns(rows, by, lists).map((c) => [c.label, c.items.map((i) => i.title)]);

  it("lists every status by name, a completed task under Closed", () => {
    expect(shape("status")).toEqual([
      ["Closed", ["done"]],
      ["In Progress", []],
      ["Open", ["req", "ms"]],
    ]);
  });

  it("groups by priority, owner and module, the unassigned last", () => {
    expect(shape("priority")).toEqual([
      ["Low", []],
      ["High", ["req"]],
      ["Unassigned", ["done", "ms"]],
    ]);
    expect(shape("owner")).toEqual([
      ["Amir", ["done"]],
      ["Zoe", ["req"]],
      ["Unassigned", ["ms"]],
    ]);
    expect(shape("module")).toEqual([
      ["General Task", ["done"]],
      ["Milestone Task", ["ms"]],
      ["Request", ["req"]],
    ]);
  });
});
