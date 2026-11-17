// Phase 229: the request list's other columns, as the reference's column chooser offers them.
import { describe, expect, it } from "vitest";
import { CELL_COLUMNS, cellSelect, cellText, isCellColumn, type CellFormat } from "./list-cells";
import { LIST_COLUMNS, normaliseViewQuery, parseColumns } from "./list-columns";
import { REQUEST_SORTS } from "./sort";

const format: CellFormat = {
  ref: (r) => `${r.kind === "INCIDENT" ? "INC-" : "SR-"}${r.number}`,
  projectRef: (n) => `PRJ-${n}`,
  money: (n) => `₹${n.toFixed(2)}`,
};

describe("the request list's other columns", () => {
  it("are columns of the list, off by default, after its first ten", () => {
    const keys = LIST_COLUMNS.map((c) => c.key as string);
    // Phase 230's drawn columns (Tasks, Worklog timer) come after them.
    expect(keys.slice(10)).toEqual([...CELL_COLUMNS, "tasks", "worklogTimer"]);
    for (const k of CELL_COLUMNS) expect(LIST_COLUMNS.find((c) => c.key === k)?.default).toBe(false);
    expect(keys.filter(isCellColumn)).toHaveLength(CELL_COLUMNS.length);
    expect(isCellColumn("requester")).toBe(false);
  });

  it("carry the sorts' names where the list sorts by them", () => {
    const sorts = REQUEST_SORTS as Record<string, { label: string }>;
    for (const k of ["createdBy", "department", "requestType", "mode", "level", "impact", "urgency", "item", "template", "editor", "lastUpdatedBy", "maintenance", "project", "totalCost"]) {
      expect(LIST_COLUMNS.find((c) => c.key === k)?.label).toBe(sorts[k].label);
    }
    expect(Object.keys(REQUEST_SORTS)).toEqual(expect.arrayContaining(CELL_COLUMNS.filter((k) => k !== "approvalStatus" && k !== "linkedTo")));
  });

  it("keep their place in the address and in a saved view", () => {
    expect(parseColumns(["totalCost", "requester", "approvalStatus", "cf.tier"])).toEqual(["requester", "approvalStatus", "totalCost", "cf.tier"]);
    expect(normaliseViewQuery("col=linkedTo&col=status").columns).toEqual(["status", "linkedTo"]);
  });

  it("read only what the columns shown need", () => {
    expect(cellSelect([])).toEqual({ id: true, site: { select: { timeZone: true } } });
    expect(cellSelect(["responded", "editor", "serviceCategory", "template", "linkedTo", "approvalStatus", "totalCost"])).toEqual({
      id: true,
      site: { select: { timeZone: true } },
      firstRespondedAt: true,
      editor: { select: { name: true } },
      template: { select: { name: true, serviceCategory: { select: { name: true } } } },
      parentLink: { select: { to: { select: { number: true, kind: true } } } },
      approvalStatus: true,
    });
  });

  it("show names, dates, the approval, the linked request and the looked-up values", () => {
    const row = {
      id: "r1",
      site: { timeZone: "Asia/Kolkata" },
      resolvedAt: new Date("2026-11-17T04:30:00Z"),
      closedAt: null,
      department: { name: " Finance " },
      mode: null,
      template: { name: "Laptop request", serviceCategory: { name: "Hardware" } },
      approvalStatus: "PENDING",
      parentLink: { to: { number: 23, kind: "SERVICE_REQUEST" as const } },
    };
    expect(cellText("department", row, undefined, format)).toBe("Finance");
    expect(cellText("mode", row, undefined, format)).toBeNull();
    expect(cellText("template", row, undefined, format)).toBe("Laptop request");
    expect(cellText("serviceCategory", row, undefined, format)).toBe("Hardware");
    expect(cellText("resolved", row, undefined, format)).toMatch(/17 Nov 2026.*10:00/);
    expect(cellText("completed", row, undefined, format)).toBeNull();
    expect(cellText("approvalStatus", row, undefined, format)).toBe("Pending approval");
    expect(cellText("approvalStatus", { id: "r2", approvalStatus: "NOT_CONFIGURED" }, undefined, format)).toBeNull();
    expect(cellText("linkedTo", row, undefined, format)).toBe("SR-23");
    expect(cellText("linkedTo", { id: "r2", parentLink: null }, undefined, format)).toBeNull();
    expect(cellText("lastUpdatedBy", row, "Ann", format)).toBe("Ann");
    expect(cellText("maintenance", row, null, format)).toBeNull();
    expect(cellText("project", row, 7, format)).toBe("PRJ-7");
    expect(cellText("totalCost", row, 35, format)).toBe("₹35.00");
    expect(cellText("totalCost", row, 0, format)).toBe("₹0.00");
    expect(cellText("totalCost", row, undefined, format)).toBeNull();
  });
});
