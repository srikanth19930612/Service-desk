// Phase 243: a request's History by day, filtered by operation, field and period.
import { describe, expect, it } from "vitest";
import { changesOf, filterHistory, historyChoices, historyDays, HISTORY_RANGES, isHistoryFiltered, parseHistoryFilter, type HistoryFilter } from "./history-view";

const KOLKATA = "Asia/Kolkata";
// Wednesday 18 November 2026, 11:30 in India.
const NOW = new Date("2026-11-18T06:00:00Z");
const change = (field: string, label: string) => ({ field, label, from: "a", to: "b" });
// Newest first, as the tab reads them.
const items = [
  { id: "note", at: new Date("2026-11-18T05:00:00Z"), action: "comment.note", changes: [] },
  { id: "status", at: new Date("2026-11-18T04:00:00Z"), action: "request.updated", changes: [change("statusId", "Status")] },
  { id: "floor", at: new Date("2026-11-10T04:00:00Z"), action: "request.updated", changes: [change("cf.floor", "Floor"), change("priorityId", "Priority")] },
  { id: "created", at: new Date("2026-10-20T04:00:00Z"), action: "request.created", changes: [] },
];
const none: HistoryFilter = { ops: [], fields: [], range: "all", from: "", to: "" };
const ids = (f: HistoryFilter) => filterHistory(items, f, NOW, KOLKATA).map((x) => x.id);
const label = (a: string) => ({ "comment.note": "Note added", "request.updated": "Updated", "request.created": "Request created" })[a] ?? a;

describe("a request's History filter", () => {
  it("offers the reference's periods, in its order", () => {
    expect(Object.values(HISTORY_RANGES)).toEqual(["All", "Today", "Last 7 days", "Last 30 days", "This month", "Last month", "Custom range"]);
  });

  it("reads the address, dropping what it does not know", () => {
    expect(parseHistoryFilter({})).toEqual(none);
    expect(parseHistoryFilter({ hop: ["comment.note", "comment.note", " "], hfield: "statusId", hrange: "last7" })).toEqual({ ops: ["comment.note"], fields: ["statusId"], range: "last7", from: "", to: "" });
    expect(parseHistoryFilter({ hrange: "custom", hfrom: "2026-11-01", hto: "not a day" })).toEqual({ ...none, range: "custom", from: "2026-11-01" });
    // Days count only with a custom range; an unknown period is All.
    expect(parseHistoryFilter({ hrange: "fortnight", hfrom: "2026-11-01" })).toEqual(none);
    expect(isHistoryFiltered(none)).toBe(false);
    expect(isHistoryFiltered({ ...none, range: "today" })).toBe(true);
  });

  it("reads only well-formed field changes from what was stored", () => {
    expect(changesOf({ changes: [change("statusId", "Status"), { label: "No field" }, null] })).toEqual([change("statusId", "Status")]);
    expect(changesOf(null)).toEqual([]);
    expect(changesOf({ reason: "Waiting" })).toEqual([]);
  });

  it("offers the operations and fields this history holds, by name, additional fields apart", () => {
    expect(historyChoices(items, label)).toEqual({
      ops: [
        { value: "comment.note", label: "Note added" },
        { value: "request.created", label: "Request created" },
        { value: "request.updated", label: "Updated" },
      ],
      fields: [
        { value: "priorityId", label: "Priority" },
        { value: "statusId", label: "Status" },
      ],
      additional: [{ value: "cf.floor", label: "Floor" }],
    });
  });

  it("keeps the entries of a chosen operation or changing a chosen field", () => {
    expect(ids(none)).toEqual(["note", "status", "floor", "created"]);
    expect(ids({ ...none, ops: ["comment.note"] })).toEqual(["note"]);
    expect(ids({ ...none, fields: ["cf.floor"] })).toEqual(["floor"]);
    // Either one: an operation or a field.
    expect(ids({ ...none, ops: ["request.created"], fields: ["statusId"] })).toEqual(["status", "created"]);
  });

  it("keeps the entries of the period, in the reader's days", () => {
    expect(ids({ ...none, range: "today" })).toEqual(["note", "status"]);
    expect(ids({ ...none, range: "last7" })).toEqual(["note", "status"]);
    expect(ids({ ...none, range: "last30" })).toEqual(["note", "status", "floor", "created"]);
    expect(ids({ ...none, range: "this_month" })).toEqual(["note", "status", "floor"]);
    expect(ids({ ...none, range: "last_month" })).toEqual(["created"]);
    expect(ids({ ...none, range: "custom", from: "2026-11-10", to: "2026-11-17" })).toEqual(["floor"]);
    expect(ids({ ...none, range: "today", fields: ["statusId"] })).toEqual(["status"]);
  });

  it("groups the entries by day, newest first, each named by its date", () => {
    expect(historyDays(items, KOLKATA).map((d) => [d.key, d.label, d.items.map((x) => x.id)])).toEqual([
      ["2026-11-18", "18 Nov 2026", ["note", "status"]],
      ["2026-11-10", "10 Nov 2026", ["floor"]],
      ["2026-10-20", "20 Oct 2026", ["created"]],
    ]);
    expect(historyDays(items, KOLKATA, "yyyy-MM-dd HH:mm:ss")[0].label).toBe("2026-11-18");
  });
});
