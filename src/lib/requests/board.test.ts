import { describe, expect, it } from "vitest";
import { BOARD_COLUMN_CAP, BOARD_FIELD, BOARD_MOVE_RIGHT, BOARD_SORTS, boardByOf, boardColumnsOf, boardMoveTargets } from "./board";
import { listQuery, normaliseViewQuery } from "./list-columns";
import { parseListParams, requestOrderBy } from "./queries";
import { isRequestComputedSort } from "./sort";

describe("the request board's grouping (Phase 409)", () => {
  it("reads a grouping from the address and falls back to status", () => {
    expect(boardByOf("priority")).toBe("priority");
    expect(boardByOf("site")).toBe("site");
    expect(boardByOf("")).toBe("status");
    expect(boardByOf("toString")).toBe("status");
    expect(boardByOf(["group"])).toBe("status");
    expect(boardByOf(undefined)).toBe("status");
  });

  it("keeps the grouping in the address, and leaves the board's own out", () => {
    expect(parseListParams({}).by).toBe("status");
    expect(parseListParams({ by: "technician" }).by).toBe("technician");
    expect(parseListParams({ by: "nonsense" }).by).toBe("status");
    // Existing addresses are unchanged: by status writes nothing.
    expect(listQuery(parseListParams({ layout: "board" }))).toBe("?layout=board");
    expect(listQuery(parseListParams({ layout: "board", by: "status" }))).toBe("?layout=board");
    expect(listQuery(parseListParams({}), { by: "status" })).toBe("");
    const p = parseListParams({ view: "mine", layout: "board", by: "group" });
    expect(listQuery(p)).toBe("?view=mine&layout=board&by=group");
    // Through paging, a period, a filter and a sort.
    expect(listQuery(p, { page: 2 })).toBe("?view=mine&page=2&layout=board&by=group");
    expect(listQuery(p, { range: "today" })).toBe("?view=mine&range=today&layout=board&by=group");
    expect(listQuery(p, { priorityId: "p1", sort: "dueBy", dir: "asc" })).toBe("?view=mine&priority=p1&sort=dueBy&dir=asc&layout=board&by=group");
    // And back to status.
    expect(listQuery(p, { by: "status" })).toBe("?view=mine&layout=board");
  });

  it("keeps the grouping in a saved view", () => {
    expect(normaliseViewQuery("view=mine&layout=board&by=priority&page=3")).toEqual({ params: "view=mine&layout=board&by=priority", columns: [] });
    expect(normaliseViewQuery("layout=board&by=status")).toEqual({ params: "layout=board", columns: [] });
    expect(normaliseViewQuery("layout=board&by=evil")).toEqual({ params: "layout=board", columns: [] });
  });

  it("names the request field and the right of each grouping", () => {
    expect(BOARD_FIELD).toEqual({ status: "statusId", priority: "priorityId", technician: "technicianId", group: "groupId", site: "siteId" });
    // Who works on a request is an assignment; the rest is an edit (as the list's bulk actions ask).
    expect(BOARD_MOVE_RIGHT).toEqual({ status: "edit", priority: "edit", site: "edit", technician: "assign", group: "assign" });
  });
});

describe("the request board's columns (Phase 409)", () => {
  const statuses = [
    { id: "open", label: "Open" },
    { id: "hold", label: "On Hold" },
    { id: "resolved", label: "Resolved", completed: true },
    { id: "closed", label: "Closed", completed: true },
  ];

  it("by status: every status in order, a completed one only when it holds requests", () => {
    const { columns, leftOut } = boardColumnsOf("status", [{ key: "open", count: 3 }, { key: "closed", count: 1 }], statuses);
    expect(columns).toEqual([
      { key: "open", label: "Open", count: 3, completed: false },
      { key: "hold", label: "On Hold", count: 0, completed: false },
      { key: "closed", label: "Closed", count: 1, completed: true },
    ]);
    expect(leftOut).toEqual({ columns: 0, requests: 0 });
  });

  it("by priority: every priority, then Not set only when requests have none", () => {
    const priorities = [
      { id: "high", label: "High" },
      { id: "low", label: "Low" },
    ];
    expect(boardColumnsOf("priority", [{ key: "low", count: 2 }], priorities).columns.map((c) => [c.key, c.count])).toEqual([
      ["high", 0],
      ["low", 2],
    ]);
    expect(boardColumnsOf("priority", [{ key: "low", count: 2 }, { key: null, count: 4 }], priorities).columns.map((c) => [c.key, c.label, c.count])).toEqual([
      ["high", "High", 0],
      ["low", "Low", 2],
      ["none", "Not set", 4],
    ]);
  });

  it("by technician, group or site: only values with requests, the fullest first, those without one first", () => {
    const people = [
      { id: "a", label: "Ada" },
      { id: "b", label: "bob" },
      { id: "c", label: "Cy" },
      { id: "d", label: "Dee" },
    ];
    const { columns } = boardColumnsOf("technician", [{ key: "c", count: 5 }, { key: "b", count: 2 }, { key: "a", count: 2 }, { key: null, count: 1 }], people);
    expect(columns.map((c) => [c.key, c.label, c.count])).toEqual([
      ["none", "Unassigned", 1],
      ["c", "Cy", 5],
      ["a", "Ada", 2],
      ["b", "bob", 2],
    ]);
    // Without unassigned requests there is no such column.
    expect(boardColumnsOf("group", [{ key: "a", count: 1 }], people).columns.map((c) => c.key)).toEqual(["a"]);
    expect(boardColumnsOf("site", [{ key: null, count: 2 }], people).columns.map((c) => [c.key, c.label])).toEqual([["none", "No site"]]);
    expect(boardColumnsOf("group", [], people).columns).toEqual([]);
  });

  it("caps the named columns and says what was left out", () => {
    const many = Array.from({ length: BOARD_COLUMN_CAP + 3 }, (_, i) => ({ id: `t${i}`, label: `Tech ${String(i).padStart(2, "0")}` }));
    const counts = many.map((t, i) => ({ key: t.id, count: 100 - i }));
    const { columns, leftOut } = boardColumnsOf("technician", [...counts, { key: null, count: 7 }], many);
    expect(columns).toHaveLength(BOARD_COLUMN_CAP + 1);
    expect(columns[0].key).toBe("none");
    expect(columns.at(-1)?.key).toBe(`t${BOARD_COLUMN_CAP - 1}`);
    // The three with the fewest requests: 100 - 12, 100 - 13 and 100 - 14.
    expect(leftOut).toEqual({ columns: 3, requests: 88 + 87 + 86 });
  });

  it("shows only the column the list is filtered to", () => {
    expect(boardColumnsOf("status", [{ key: "open", count: 3 }], statuses, "hold").columns).toEqual([{ key: "hold", label: "On Hold", count: 0, completed: false }]);
    // A completed status that was asked for is shown though it is empty.
    expect(boardColumnsOf("status", [], statuses, "closed").columns.map((c) => c.key)).toEqual(["closed"]);
    expect(boardColumnsOf("priority", [{ key: null, count: 2 }], [{ id: "high", label: "High" }], "none").columns).toEqual([{ key: "none", label: "Not set", count: 2, completed: false }]);
    // An unknown value has no column, and a status is never "none".
    expect(boardColumnsOf("group", [{ key: "a", count: 1 }], [{ id: "a", label: "A" }], "gone").columns).toEqual([]);
    expect(boardColumnsOf("status", [], statuses, "none").columns).toEqual([]);
  });
});

describe("the request board's sorts and moves (Phase 409)", () => {
  it("sorts by what the database orders itself", () => {
    const keys = Object.keys(BOARD_SORTS);
    expect(keys).toEqual(["id", "subject", "created", "dueBy", "responseDue", "responded", "resolved", "completed", "lastUpdated", "status"]);
    expect(keys.some((k) => isRequestComputedSort(k))).toBe(false);
    // Each of them has a database order; a worked-out sort keeps the board newest first.
    for (const key of keys) expect(requestOrderBy(parseListParams({ sort: key, dir: "asc" }))).not.toEqual(requestOrderBy(parseListParams({})));
    expect(requestOrderBy(parseListParams({ sort: "technician", dir: "asc" }))).toEqual(requestOrderBy(parseListParams({})));
  });

  it("offers every other value, and none for all but a status", () => {
    const statuses = [
      { value: "open", label: "Open" },
      { value: "hold", label: "On Hold" },
    ];
    expect(boardMoveTargets("status", statuses, "open")).toEqual([{ value: "hold", label: "On Hold" }]);
    const priorities = [
      { value: "high", label: "High" },
      { value: "low", label: "Low" },
    ];
    expect(boardMoveTargets("priority", priorities, "high").map((t) => t.value)).toEqual(["none", "low"]);
    expect(boardMoveTargets("priority", priorities, "none").map((t) => t.value)).toEqual(["high", "low"]);
    expect(boardMoveTargets("site", [], "none")).toEqual([]);
  });

  it("offers a grouped request only the technicians of its group", () => {
    const techs = [
      { value: "a", label: "Ada", groups: ["g1"] },
      { value: "b", label: "Bob", groups: ["g2"] },
      { value: "c", label: "Cy", groups: ["g1", "g2"] },
      { value: "d", label: "Dee" },
    ];
    expect(boardMoveTargets("technician", techs, "none", null).map((t) => t.value)).toEqual(["a", "b", "c", "d"]);
    expect(boardMoveTargets("technician", techs, "a", "g1").map((t) => [t.value, t.label])).toEqual([
      ["none", "Unassigned"],
      ["c", "Cy"],
    ]);
    // The group does not narrow another grouping's values.
    expect(boardMoveTargets("group", [{ value: "g1", label: "One" }, { value: "g2", label: "Two" }], "g1", "g1").map((t) => t.value)).toEqual(["none", "g2"]);
  });
});
