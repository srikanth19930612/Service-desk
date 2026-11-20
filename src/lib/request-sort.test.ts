// Phase 213: the request list's Table settings: its sort columns, the older sorts still read, the
// database order, and sorts worked out per request.
import { describe, expect, it } from "vitest";
import { listQuery } from "./requests/list-columns";
import { parseListParams, requestOrderBy } from "./requests/queries";
import { isRequestComputedSort, REQUEST_SORTS, requestSortOf, requestSortValue, sortedRequestIds, type RequestSortRow } from "./requests/sort";

const row = (id: string, number: number, extra: Partial<RequestSortRow> = {}): RequestSortRow => ({ id, number, ...extra });

describe("the request list's sort columns", () => {
  it("offer the reference's columns that have a field here", () => {
    const labels = Object.values(REQUEST_SORTS).map((c) => c.label);
    for (const label of [
      "Subject",
      "Mode",
      "Group",
      "Requester name",
      "Created date",
      "Item",
      "Level",
      "Impact",
      "Service category",
      "SLA",
      "Resolved time",
      "Priority",
      "Created by",
      "Response due date",
      "Last updated time",
      "Sub category",
      "Status",
      "Template",
      "Request type",
      "ID",
      "Responded time",
      "Urgency",
      "Department",
      "Technician",
      "Due by date",
      "Site",
      "Completed time",
      "Category",
    ])
      expect(labels).toContain(label);
    // Phase 228: these have something behind them now.
    for (const label of ["Total cost", "Editor", "Project ID", "Maintenance", "Last updated by"]) expect(labels).toContain(label);
    // No field behind these here.
    for (const label of ["Workflow", "Service cost", "On behalf of user", "Completed by denial"]) expect(labels).not.toContain(label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("sort by a value looked up in another table, empty last either way (Phase 228)", () => {
    const rows = [row("a", 1, { looked: 250 }), row("b", 2), row("c", 3, { looked: 40.5 }), row("d", 4, { looked: 250 })];
    expect(sortedRequestIds("totalCost", "asc", rows)).toEqual(["c", "d", "a", "b"]);
    expect(sortedRequestIds("totalCost", "desc", rows)).toEqual(["d", "a", "c", "b"]);
    expect(requestSortValue("maintenance", row("x", 9, { looked: "Weekly backup" }))).toBe("Weekly backup");
    expect(requestSortValue("project", row("x", 9))).toBeNull();
    expect(requestSortValue("editor", row("x", 9, { editor: { name: " Ann " } }))).toBe("Ann");
    expect(requestSortOf("lastUpdatedBy", "asc")).toEqual({ sort: "lastUpdatedBy", dir: "asc" });
  });

  it("are each either worked out per request or a field the database sorts", () => {
    const byDatabase = Object.keys(REQUEST_SORTS).filter((k) => !isRequestComputedSort(k));
    expect(byDatabase).toEqual(["id", "subject", "created", "dueBy", "responseDue", "responded", "resolved", "completed", "lastUpdated", "status"]);
    expect(requestOrderBy({ sort: "dueBy", dir: "asc" })).toEqual([{ resolutionDueAt: { sort: "asc", nulls: "last" } }, { number: "desc" }]);
    expect(requestOrderBy({ sort: "status", dir: "desc" })).toEqual([{ status: { name: "desc" } }, { number: "desc" }]);
    expect(requestOrderBy({ sort: "id", dir: "asc" })).toEqual([{ number: "asc" }]);
    // No column, or one worked out per request: the database's order is newest first.
    expect(requestOrderBy({ sort: null, dir: "desc" })).toEqual([{ createdAt: "desc" }, { number: "desc" }]);
    expect(requestOrderBy({ sort: "technician", dir: "asc" })).toEqual([{ createdAt: "desc" }, { number: "desc" }]);
  });
});

describe("the sort in an address", () => {
  it("is a column and a way, an older sort read as its column, or none", () => {
    expect(requestSortOf("technician", "asc")).toEqual({ sort: "technician", dir: "asc" });
    expect(requestSortOf("subject", undefined)).toEqual({ sort: "subject", dir: "desc" });
    expect(requestSortOf("oldest", "desc")).toEqual({ sort: "created", dir: "asc" });
    expect(requestSortOf("due", undefined)).toEqual({ sort: "dueBy", dir: "asc" });
    expect(requestSortOf("updated", undefined)).toEqual({ sort: "lastUpdated", dir: "desc" });
    expect(requestSortOf("number", undefined)).toEqual({ sort: "id", dir: "desc" });
    for (const raw of ["newest", "toString", "", undefined]) expect(requestSortOf(raw, "asc")).toEqual({ sort: null, dir: "desc" });
  });

  it("goes back into the address with its way", () => {
    expect(listQuery(parseListParams({ sort: "priority", dir: "asc", view: "all" }))).toBe("?view=all&sort=priority&dir=asc");
    expect(listQuery(parseListParams({ sort: "due" }))).toBe("?sort=dueBy&dir=asc");
    expect(listQuery(parseListParams({ sort: "newest", dir: "asc" }))).toBe("");
  });
});

describe("a request's sort value", () => {
  it("is a name, the template's service category, or a pick list's place", () => {
    expect(requestSortValue("technician", row("a", 1, { technician: { name: " Ann " } }))).toBe("Ann");
    expect(requestSortValue("requester", row("a", 1, { requester: { name: "Bob" } }))).toBe("Bob");
    expect(requestSortValue("template", row("a", 1, { template: { name: "Laptop", serviceCategory: { name: "Hardware" } } }))).toBe("Laptop");
    expect(requestSortValue("serviceCategory", row("a", 1, { template: { name: "Laptop", serviceCategory: { name: "Hardware" } } }))).toBe("Hardware");
    expect(requestSortValue("serviceCategory", row("a", 1, { template: null }))).toBeNull();
    expect(requestSortValue("priority", row("a", 1, { priorityId: "p" }), { ranks: new Map([["p", 2]]) })).toBe(2);
  });

  it("puts requests with no technician last whichever way", () => {
    const rows = [row("n", 9, { technician: null }), row("z", 1, { technician: { name: "Zed" } }), row("a", 2, { technician: { name: "ann" } })];
    expect(sortedRequestIds("technician", "asc", rows)).toEqual(["a", "z", "n"]);
    expect(sortedRequestIds("technician", "desc", rows)).toEqual(["z", "a", "n"]);
  });
});
