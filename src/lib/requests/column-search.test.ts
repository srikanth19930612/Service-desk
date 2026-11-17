// Phase 234: the request list's search row for the Phase 229 columns the reference has a box for.
import { describe, expect, it } from "vitest";
import { listQuery } from "./list-columns";
import { COLUMN_SEARCH, columnSearchWhere, LOOKED_UP_SEARCH, parseListParams } from "./queries";

const has = (v: string) => ({ contains: v, mode: "insensitive" });

describe("the request list's search row", () => {
  it("has boxes for the named columns, none for dates, tasks, approval, links or the timer", () => {
    for (const k of ["createdBy", "department", "requestType", "mode", "level", "impact", "urgency", "subCategory", "item", "serviceCategory", "template", "sla", "editor", "lastUpdatedBy", "maintenance"]) {
      expect(COLUMN_SEARCH).toContain(k);
    }
    for (const k of ["responseDue", "responded", "resolved", "completed", "tasks", "approvalStatus", "linkedTo", "worklogTimer", "project", "totalCost"]) {
      expect(COLUMN_SEARCH as readonly string[]).not.toContain(k);
    }
  });

  it("matches a record's name, ignoring case", () => {
    expect(columnSearchWhere({ department: "fin", editor: "ann", sla: "gold" })).toEqual([{ department: { name: has("fin") } }, { sla: { name: has("gold") } }, { editor: { name: has("ann") } }]);
    expect(columnSearchWhere({ serviceCategory: "hard" })).toEqual([{ template: { serviceCategory: { name: has("hard") } } }]);
  });

  it("matches the requests looked up for Last updated by and Maintenance, none when nothing was", () => {
    expect(LOOKED_UP_SEARCH).toEqual(["lastUpdatedBy", "maintenance"]);
    expect(columnSearchWhere({ lastUpdatedBy: "ann", maintenance: "backup" }, { lastUpdatedBy: ["r1"], maintenance: ["r2", "r3"] })).toEqual([{ id: { in: ["r1"] } }, { id: { in: ["r2", "r3"] } }]);
    expect(columnSearchWhere({ maintenance: "backup" })).toEqual([{ id: { in: [] } }]);
  });

  it("keeps the new boxes in the address", () => {
    const p = parseListParams({ view: "all", cs_department: " Finance ", cs_maintenance: "backup", cs_nope: "x" });
    expect(p.cs).toEqual({ department: "Finance", maintenance: "backup" });
    expect(listQuery(p)).toBe("?view=all&cs_department=Finance&cs_maintenance=backup");
  });
});
