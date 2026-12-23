import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import { activityView, columnKeyOf, createdRange, listDetail, queueColumns, sortQueue, TIME_RANGES, whenText, type QueueItem, type TimeRange } from "./activity-queue";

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
  id: over.title ?? "x",
  source: "activity",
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
  ownerId: null,
  group: null,
  site: null,
  scheduledStart: null,
  scheduledEnd: null,
  ...over,
});

describe("sorting", () => {
  const high = { id: "p-high", name: "High", color: "#d03b3b", sortOrder: 3 };
  const low = { id: "p-low", name: "Low", color: "#0ca30c", sortOrder: 1 };
  const rows = [
    item({ title: "b", priority: low, createdAt: new Date("2026-11-02T00:00:00Z"), dueAt: new Date("2026-11-05T00:00:00Z") }),
    item({ title: "A", priority: high, createdAt: new Date("2026-11-03T00:00:00Z") }),
    item({ title: "c", createdAt: new Date("2026-11-01T00:00:00Z"), dueAt: new Date("2026-11-04T00:00:00Z") }),
  ];
  const titles = (r: QueueItem[]) => r.map((i) => i.title);

  it("sorts by any column, blanks last either way", () => {
    expect(titles(sortQueue(rows, "created", "desc", zone))).toEqual(["A", "b", "c"]);
    expect(titles(sortQueue(rows, "subject", "asc", zone))).toEqual(["A", "b", "c"]);
    expect(titles(sortQueue(rows, "due", "asc", zone))).toEqual(["c", "b", "A"]);
    expect(titles(sortQueue(rows, "due", "desc", zone))).toEqual(["b", "c", "A"]);
    expect(titles(sortQueue(rows, "priority", "desc", zone))).toEqual(["A", "b", "c"]);
  });
});

// Phase 411: a project task is due and scheduled by the day, kept at midnight UTC.
describe("a project task's days", () => {
  const at = (s: string) => new Date(s);
  const days = { source: "project" as const, scheduledStart: at("2026-12-22T00:00:00Z"), scheduledEnd: at("2026-12-23T00:00:00Z"), dueAt: at("2026-12-23T00:00:00Z") };
  const task = item({ title: "task", ...days });

  it("are shown without a time, in any zone; the same instant on another task is a moment", () => {
    for (const z of [zone, "America/New_York"]) {
      expect(whenText(task, task.dueAt!, z)).toBe("23 Dec 2026");
      expect(listDetail(task, "scheduledStart", z)).toBe("22 Dec 2026");
      expect(listDetail(task, "scheduledEnd", z)).toBe("23 Dec 2026");
    }
    const timed = item({ ...days, source: "work" });
    expect(whenText(timed, timed.dueAt!, zone)).toMatch(/^23 Dec 2026, 5:30/);
    expect(listDetail(timed, "scheduledEnd", "America/New_York")).toMatch(/^22 Dec 2026, 7:00/);
  });

  it("sort from the start of the first day to the end of the last, where the person is", () => {
    const timed = (title: string, s: string) => item({ title, scheduledStart: at(s), scheduledEnd: at(s), dueAt: at(s) });
    const order = (key: "due" | "scheduledStart" | "scheduledEnd", z: string, others: QueueItem[]) => sortQueue([...others, task], key, "asc", z).map((i) => i.title);
    // India: the 22nd begins at 18:30 UTC on the 21st, the 23rd ends at 18:30 UTC.
    expect(order("scheduledStart", zone, [timed("before", "2026-12-21T18:00:00Z"), timed("after", "2026-12-21T19:00:00Z")])).toEqual(["before", "task", "after"]);
    for (const key of ["due", "scheduledEnd"] as const) expect(order(key, zone, [timed("before", "2026-12-23T18:00:00Z"), timed("after", "2026-12-23T19:00:00Z")])).toEqual(["before", "task", "after"]);
    // New York: from 05:00 UTC on the 22nd to 05:00 UTC on the 24th.
    expect(order("scheduledStart", "America/New_York", [timed("before", "2026-12-22T04:00:00Z"), timed("after", "2026-12-22T06:00:00Z")])).toEqual(["before", "task", "after"]);
    for (const key of ["due", "scheduledEnd"] as const) expect(order(key, "America/New_York", [timed("before", "2026-12-24T04:00:00Z"), timed("after", "2026-12-24T06:00:00Z")])).toEqual(["before", "task", "after"]);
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
      { id: "p-low", name: "Low", color: "#0ca30c" },
      { id: "p-high", name: "High", color: "#d03b3b" },
      { id: "p-crit", name: "Critical", color: "#7a0000" },
    ],
    owners: [
      { id: "u-zoe", name: "Zoe" },
      { id: "u-amir", name: "Amir" },
      { id: "u-bea", name: "Bea" },
    ],
  };
  const rows = [
    item({ title: "req", kind: "request", source: "request", module: "Request", status: "Open", owner: "Zoe", ownerId: "u-zoe", priority: { id: "p-high", name: "High", color: "#d03b3b", sortOrder: 3 } }),
    item({ title: "done", status: "Closed", statusLabel: "Completed", owner: "Amir", ownerId: "u-amir" }),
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

  it("groups by priority and owner as the reference lists them: Unassigned first, then by name, empty ones too", () => {
    expect(shape("priority")).toEqual([
      ["Unassigned", ["done", "ms"]],
      ["Critical", []],
      ["High", ["req"]],
      ["Low", []],
    ]);
    expect(shape("owner")).toEqual([
      ["Unassigned", ["ms"]],
      ["Amir", ["done"]],
      ["Bea", []],
      ["Zoe", ["req"]],
    ]);
  });

  it("has just Requests and Tasks by module", () => {
    expect(shape("module")).toEqual([
      ["Requests", ["req"]],
      ["Tasks", ["done", "ms"]],
    ]);
  });

  it("keys priority and owner columns by id, so two of a name stay apart", () => {
    const twins = [item({ title: "a", owner: "Sam", ownerId: "u-1" }), item({ title: "b", owner: "Sam", ownerId: "u-2" })];
    const cols = queueColumns(twins, "owner", { statuses: [], priorities: [] });
    expect(cols.map((c) => [c.key, c.label, c.items.length])).toEqual([
      ["unassigned", "Unassigned", 0],
      ["u-1", "Sam", 1],
      ["u-2", "Sam", 1],
    ]);
    expect([columnKeyOf(twins[0], "owner"), columnKeyOf(rows[0], "priority"), columnKeyOf(rows[1], "status"), columnKeyOf(rows[0], "module")]).toEqual(["u-1", "p-high", "closed", "requests"]);
  });
});

describe("list details", () => {
  it("shows each chosen detail, a dash when blank and Unassigned for no priority", () => {
    const full = item({ statusLabel: "Completed", group: "Network", owner: "Zoe", site: "Pune", scheduledStart: new Date("2026-11-02T00:00:00Z"), scheduledEnd: new Date("2026-11-03T00:00:00Z") });
    expect(["status", "priority", "group", "owner", "scheduledStart", "scheduledEnd", "site"].map((k) => listDetail(full, k, "UTC"))).toEqual(["Completed", "Unassigned", "Network", "Zoe", "2 Nov 2026, 12:00 am", "3 Nov 2026, 12:00 am", "Pune"]);
    expect(["group", "owner", "scheduledStart", "scheduledEnd", "site"].map((k) => listDetail(item({}), k, "UTC"))).toEqual(["-", "-", "-", "-", "-"]);
  });
});
