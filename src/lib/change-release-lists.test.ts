// Phase 172: the change and release lists' views, table settings and columns.
import { describe, expect, it } from "vitest";
import { APPROVED_CHANGE, CHANGE_SORTS, CHANGE_VIEWS, changeViewOrder, changeViewWhere, isChangeView, myChanges } from "./changes/list";
import { chosenColumns } from "./list-columns";
import { orderFor, pageSizeOf, sortDirOf, sortKeyOf } from "./list-table";
import { isReleaseView, myReleases, RELEASE_SORTS, RELEASE_VIEWS, releaseViewOrder, releaseViewWhere } from "./releases/list";

const now = new Date("2026-11-12T10:00:00Z");
const ctx = { userId: "u1", now, maintenanceIds: ["c1", "c2"] };

describe("table settings", () => {
  it("take only the offered page sizes", () => {
    expect(pageSizeOf("50")).toBe(50);
    expect(pageSizeOf("100")).toBe(100);
    expect(pageSizeOf("30")).toBe(25);
    expect(pageSizeOf("1e3")).toBe(25);
    expect(pageSizeOf(undefined, 10)).toBe(10);
  });

  it("take only the list's own sort columns and a known order", () => {
    expect(sortKeyOf(CHANGE_SORTS, "scheduledStart")).toBe("scheduledStart");
    expect(sortKeyOf(CHANGE_SORTS, "__proto__")).toBeNull();
    // Releases have no workflow here (Phase 209 added the reference's other sorts).
    expect(sortKeyOf(RELEASE_SORTS, "workflow")).toBeNull();
    expect(sortDirOf("asc")).toBe("asc");
    expect(sortDirOf("up")).toBeNull();
  });

  it("put empty values last and break ties by number", () => {
    expect(orderFor(CHANGE_SORTS.scheduledEnd, "asc")).toEqual([{ scheduledEnd: { sort: "asc", nulls: "last" } }, { number: "desc" }]);
    expect(orderFor(CHANGE_SORTS.title, "desc")).toEqual([{ title: "desc" }, { number: "desc" }]);
    expect(orderFor(CHANGE_SORTS.number, "asc")).toEqual([{ number: "asc" }]);
  });
});

describe("change views", () => {
  it("keep the older view keys", () => {
    for (const key of ["open", "mine", "cab", "upcoming", "closed", "all", "trash"]) expect(isChangeView(key)).toBe(true);
    expect(isChangeView("toString")).toBe(false);
    expect(Object.keys(CHANGE_VIEWS)).toHaveLength(15);
  });

  it("filter each view", () => {
    const mine = myChanges("u1");
    expect(changeViewWhere("open", ctx)).toEqual({ completedAt: null });
    expect(changeViewWhere("mine", ctx)).toEqual({ AND: [mine, { completedAt: null }] });
    expect(changeViewWhere("allMine", ctx)).toEqual(mine);
    expect(changeViewWhere("assigned", ctx)).toEqual({ AND: [{ completedAt: null }, { ownerId: "u1" }] });
    expect(changeViewWhere("unassigned", ctx)).toEqual({ AND: [{ completedAt: null }, { ownerId: null }] });
    expect(changeViewWhere("approved", ctx)).toEqual({ AND: [{ completedAt: null }, APPROVED_CHANGE] });
    expect(changeViewWhere("myUnapproved", ctx)).toEqual({ AND: [mine, { completedAt: null }, { NOT: APPROVED_CHANGE }] });
    expect(changeViewWhere("myClosed", ctx)).toEqual({ AND: [mine, { completedAt: { not: null } }] });
    expect(changeViewWhere("upcoming", ctx)).toEqual({ completedAt: null, scheduledEnd: { gte: now } });
    expect(changeViewWhere("maintenance", ctx)).toEqual({ id: { in: ["c1", "c2"] } });
    expect(changeViewWhere("trash", ctx)).toEqual({});
  });

  it("count only waiting levels that are active against approval", () => {
    expect(APPROVED_CHANGE.AND).toContainEqual({ approvalLevels: { none: { isActive: true, status: "PENDING" } } });
  });

  it("sort scheduled changes soonest first, the rest newest first", () => {
    expect(changeViewOrder("upcoming")[0]).toEqual({ scheduledStart: { sort: "asc", nulls: "last" } });
    expect(changeViewOrder("open")[0]).toEqual({ createdAt: "desc" });
  });
});

describe("release views", () => {
  it("keep the older view keys", () => {
    for (const key of ["open", "mine", "closed", "all", "trash"]) expect(isReleaseView(key)).toBe(true);
    expect(Object.keys(RELEASE_VIEWS)).toHaveLength(10);
  });

  it("filter each view", () => {
    const mine = myReleases("u1");
    expect(releaseViewWhere("mine", { userId: "u1" })).toEqual({ AND: [{ completedAt: null }, mine] });
    expect(releaseViewWhere("unassigned", { userId: "u1" })).toEqual({ AND: [{ completedAt: null }, { engineerId: null }] });
    expect(releaseViewWhere("unscheduled", { userId: "u1" })).toEqual({ AND: [{ completedAt: null }, { scheduledStart: null }] });
    expect(releaseViewWhere("cancelled", { userId: "u1" })).toEqual({ status: { systemKey: "closure.cancelled" } });
    expect(releaseViewOrder("scheduled")[0]).toEqual({ scheduledStart: { sort: "asc", nulls: "last" } });
  });
});

describe("list view columns", () => {
  it("start with the reference's columns", () => {
    expect(chosenColumns("changes", {}).map((c) => c.label)).toEqual(["Change owner", "Category", "Priority", "Change type", "Stage", "Status", "Workflow"]);
    expect(chosenColumns("releases", null).map((c) => c.label)).toEqual(["Type", "Stage", "Status", "Priority", "Release engineer", "Scheduled end"]);
  });

  it("follow a person's choice and order", () => {
    expect(chosenColumns("changes", { changes: ["risk", "owner", "nope"] }).map((c) => c.key)).toEqual(["risk", "owner"]);
  });
});
