// Phase 175: the project list's views, table settings, columns and custom view columns.
import { describe, expect, it } from "vitest";
import { catalogueOf, isViewModule, PROJECT_CRITERIA } from "./custom-view-catalogues";
import { chosenColumns, columnsOf } from "./list-columns";
import { orderFor, sortKeyOf } from "./list-table";
import { DEFAULT_PROJECT_VIEW, isProjectView, PROJECT_SORTS, PROJECT_VIEWS, projectViewOrder, projectViewWhere } from "./projects/list";
import { operatorsFor, parseCriteria } from "./record-criteria";
import { conditionWhere } from "./record-criteria-where";

const me = { userId: "u1" };

describe("project views", () => {
  it("are the reference's, with My projects and the trash, and every older key still works", () => {
    expect(Object.values(PROJECT_VIEWS)).toEqual([
      "All projects",
      "Canceled projects",
      "Closed projects",
      "Completed projects",
      "On hold projects",
      "Open projects",
      "Pending projects",
      "My projects",
      "Trash",
    ]);
    for (const old of ["open", "mine", "closed", "all"]) expect(isProjectView(old)).toBe(true);
    expect(["constructor", "toString", "", undefined, "onhold"].some(isProjectView)).toBe(false);
  });

  it("open as they always did: the projects still going", () => {
    expect(DEFAULT_PROJECT_VIEW).toBe("pending");
    expect(projectViewWhere(DEFAULT_PROJECT_VIEW, me)).toEqual({ status: { statusType: "PENDING" } });
  });

  it("filter one built-in status by its key, and Pending and Completed by the status type", () => {
    expect(projectViewWhere("open", me)).toEqual({ status: { systemKey: "open" } });
    expect(projectViewWhere("onHold", me)).toEqual({ status: { systemKey: "on_hold" } });
    expect(projectViewWhere("closed", me)).toEqual({ status: { systemKey: "closed" } });
    expect(projectViewWhere("canceled", me)).toEqual({ status: { systemKey: "canceled" } });
    expect(projectViewWhere("completed", me)).toEqual({ status: { statusType: "COMPLETED" } });
    // Phase 185: a member on the bench (inactive) does not count.
    expect(projectViewWhere("mine", me)).toEqual({ OR: [{ ownerId: "u1" }, { members: { some: { userId: "u1", isActive: true } } }] });
    expect(projectViewWhere("all", me)).toEqual({});
    expect(projectViewWhere("trash", me)).toEqual({});
  });

  it("sort by the soonest schedule end unless a column is picked", () => {
    expect(projectViewOrder()).toEqual([{ endDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }, { id: "asc" }]);
    expect(sortKeyOf(PROJECT_SORTS, "scheduleEnd")).toBe("scheduleEnd");
    expect(sortKeyOf(PROJECT_SORTS, "due")).toBeNull(); // a problem column
    expect(orderFor(PROJECT_SORTS.estimatedCost, "desc")).toEqual([{ estimatedCost: { sort: "desc", nulls: "last" } }, { number: "desc" }]);
    expect(orderFor(PROJECT_SORTS.title, "asc")).toEqual([{ title: "asc" }, { number: "desc" }]);
  });
});

describe("project List view columns", () => {
  it("start with the reference's four", () => {
    expect(chosenColumns("projects", null).map((c) => c.label)).toEqual(["Status", "Priority", "Project manager", "Project code"]);
    expect(columnsOf("projects").map((c) => c.key)).toEqual(expect.arrayContaining(["percent", "milestones", "tasks", "scheduleEnd", "createdBy", "estimatedCost"]));
  });
});

describe("project custom views", () => {
  it("have their own columns", () => {
    expect(isViewModule("projects")).toBe(true);
    expect(catalogueOf("projects")).toBe(PROJECT_CRITERIA);
    expect(Object.values(PROJECT_CRITERIA).map((f) => f.label)).toEqual(
      expect.arrayContaining(["Status", "Priority", "Project type", "Project template", "Project manager", "Project requester", "Department", "Site", "Created by", "Schedule start", "Schedule end", "Projected end"]),
    );
    // Phase 227: % completed, actual hours and cost are worked out as the list shows them; hours and
    // cost are empty until time is logged.
    expect(PROJECT_CRITERIA.percentComplete).toEqual({ kind: "worked", label: "% completed", worked: "project.percent" });
    expect(PROJECT_CRITERIA.actualHours).toEqual({ kind: "worked", label: "Actual hours", worked: "project.actualHours", nullable: true });
    expect(operatorsFor(PROJECT_CRITERIA.percentComplete)).not.toContain("isEmpty");
    expect(operatorsFor(PROJECT_CRITERIA.actualCost)).toContain("isEmpty");
    // Phase 223: the estimated hours (whole numbers) and cost, compared as numbers.
    expect(PROJECT_CRITERIA.estimatedHours).toEqual({ kind: "number", label: "Estimated hours", column: "estimatedHours", integer: true });
    expect(PROJECT_CRITERIA.estimatedCost).toEqual({ kind: "number", label: "Estimated cost", column: "estimatedCost" });
    expect(operatorsFor(PROJECT_CRITERIA.estimatedCost)).toContain("between");
  });

  it("test the status list, the manager by name and the schedule", () => {
    const clock = { now: new Date("2026-11-14T06:00:00Z"), zone: "Asia/Kolkata", firstWeekday: 1 };
    const w = (field: string, operator: "is" | "isNot" | "contains" | "isEmpty", value?: string | string[]) => conditionWhere({ field, operator, value }, PROJECT_CRITERIA, clock);
    expect(operatorsFor(PROJECT_CRITERIA.statusId)).toEqual(["is", "isNot"]); // every project has a status
    expect(w("statusId", "isNot", ["pstatus_open"])).toEqual({ statusId: { notIn: ["pstatus_open"] } });
    expect(w("owner", "contains", "anita")).toEqual({ owner: { name: { contains: "anita", mode: "insensitive" } } });
    expect(w("code", "isEmpty")).toEqual({ OR: [{ code: null }, { code: "" }] });
    expect(w("endDate", "is", "today")).toEqual({ endDate: { gte: new Date("2026-11-13T18:30:00Z"), lt: new Date("2026-11-14T18:30:00Z") } });
  });

  it("refuse another list's column in a project view", () => {
    const raw = { conditions: [{ field: "knownError", operator: "is", value: "true" }, { field: "code", operator: "contains", value: "ERP" }] };
    expect(parseCriteria(raw, PROJECT_CRITERIA, {})).toEqual({ criteria: { match: "all", conditions: [{ field: "code", operator: "contains", value: "ERP" }] }, dropped: 1 });
  });
});
