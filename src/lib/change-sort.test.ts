// Phase 208: the change list's sorts and columns as the reference has them.
import { describe, expect, it } from "vitest";
import { CHANGE_SORTS } from "./changes/list";
import { approvalLabel, CHANGE_COMPUTED_SORTS, changeSortValue, isChangeComputedSort, maintenanceLabel, sortedChangeIds, stageDate, type ChangeSortRow } from "./changes/sort";
import { chosenColumns, LIST_COLUMN_SETS } from "./list-columns";
import { inIdOrder, orderFor, sortedIdsBy, sortKeyOf } from "./list-table";

const row = (id: string, number: number, extra: Partial<ChangeSortRow> = {}): ChangeSortRow => ({ id, number, ...extra });
const at = (iso: string) => new Date(iso);
const dates = (stage: string, d: Partial<Record<"scheduledStart" | "scheduledEnd" | "actualStart" | "actualEnd", Date>>) => ({ stage, scheduledStart: null, scheduledEnd: null, actualStart: null, actualEnd: null, ...d });

describe("the change list's sort columns", () => {
  it("offer the reference's columns that have a field here, with ours kept", () => {
    const labels = Object.values(CHANGE_SORTS).map((c) => c.label);
    for (const label of [
      "Change type",
      "Maintenance",
      "Change requester",
      "Group",
      "Created time",
      "Item",
      "Workflow",
      "Approval status",
      "Impact",
      "Priority",
      "Scheduled end",
      "Reason for change",
      "Sub category",
      "Status",
      "Scheduled start",
      "Template",
      "Change ID",
      "Title",
      "Change owner",
      "Urgency",
      "Change manager",
      "Site",
      "Stage",
      "Completed time",
      "Change risk",
      "Category",
      "Next review on",
      "Release actual start",
      "Release actual end",
      "UAT scheduled start",
      "UAT actual end",
      "UAT scheduled end",
      "UAT actual start",
      "Closure code",
      "Last updated time",
    ])
      expect(labels).toContain(label);
    // Budget and Implementation status have no field; the Release stage keeps actual dates only.
    for (const label of ["Budget", "Implementation status", "Release scheduled start", "Release scheduled end"]) expect(labels).not.toContain(label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("are each either worked out per change or a field the database sorts", () => {
    for (const key of CHANGE_COMPUTED_SORTS) expect(sortKeyOf(CHANGE_SORTS, key)).toBe(key);
    const byDatabase = Object.keys(CHANGE_SORTS).filter((k) => !isChangeComputedSort(k));
    expect(byDatabase).toEqual(["number", "title", "created", "updated", "scheduledStart", "scheduledEnd", "completed", "nextReview", "status", "workflow"]);
    expect(isChangeComputedSort("toString")).toBe(false);
  });

  it("sort Status and Workflow by name and Next review on with empty dates last", () => {
    expect(orderFor(CHANGE_SORTS.status, "asc")).toEqual([{ status: { name: "asc" } }, { number: "desc" }]);
    expect(orderFor(CHANGE_SORTS.workflow, "desc")).toEqual([{ workflow: { name: "desc" } }, { number: "desc" }]);
    expect(orderFor(CHANGE_SORTS.nextReview, "desc")).toEqual([{ nextReviewAt: { sort: "desc", nulls: "last" } }, { number: "desc" }]);
  });
});

describe("a change's sort value", () => {
  it("is a trimmed name, or nothing", () => {
    expect(changeSortValue("owner", row("a", 1, { owner: { name: "  Ann  " } }))).toBe("Ann");
    expect(changeSortValue("owner", row("a", 1, { owner: null }))).toBeNull();
    expect(changeSortValue("site", row("a", 1, { site: { name: "   " } }))).toBeNull();
    expect(changeSortValue("closureCode", row("a", 1, { closureCode: { name: "Done" } }))).toBe("Done");
  });

  it("puts a ranked pick list in its Setup order", () => {
    const ranks = new Map([
      ["p-high", 0],
      ["p-low", 1],
    ]);
    expect(changeSortValue("priority", row("a", 1, { priorityId: "p-low" }), { ranks })).toBe(1);
    expect(changeSortValue("priority", row("a", 1, { priorityId: null }), { ranks })).toBeNull();
    expect(changeSortValue("risk", row("a", 1, { riskId: "gone" }), { ranks })).toBeNull();
  });

  it("is the stage's place in a change's life, approval, maintenance and the stages' dates", () => {
    expect(changeSortValue("stage", row("a", 1, { stage: "submission" }))).toBe(0);
    expect(changeSortValue("stage", row("a", 1, { stage: "close" }))).toBe(7);
    expect(changeSortValue("stage", row("a", 1, { stage: "nowhere" }))).toBeNull();
    expect(changeSortValue("approval", row("a", 1), { approved: new Set(["a"]) })).toBe("Approved");
    expect(changeSortValue("approval", row("b", 2), { approved: new Set(["a"]) })).toBe("Not approved");
    expect(changeSortValue("maintenance", row("a", 1), { maintenance: new Set(["a"]) })).toBe("Yes");
    expect(changeSortValue("maintenance", row("a", 1))).toBe("No");
    const r = row("a", 1, { stageSchedules: [dates("uat", { scheduledStart: at("2031-01-02T00:00:00Z") }), dates("release", { actualEnd: at("2031-03-04T00:00:00Z") })] });
    expect(changeSortValue("uatScheduledStart", r)).toBe(at("2031-01-02T00:00:00Z").getTime());
    expect(changeSortValue("uatScheduledEnd", r)).toBeNull();
    expect(changeSortValue("releaseActualEnd", r)).toBe(at("2031-03-04T00:00:00Z").getTime());
    expect(changeSortValue("releaseActualStart", row("a", 1))).toBeNull();
    expect(stageDate(r, "releaseActualEnd")).toEqual(at("2031-03-04T00:00:00Z"));
    expect([approvalLabel(true), approvalLabel(false), maintenanceLabel(true), maintenanceLabel(false)]).toEqual(["Approved", "Not approved", "Yes", "No"]);
  });
});

describe("sorting changes worked out per change", () => {
  const people = [row("b", 2, { owner: { name: "bob" } }), row("n", 5, { owner: null }), row("a", 3, { owner: { name: "Ann" } }), row("a2", 4, { owner: { name: "ann" } }), row("z", 1, { owner: { name: "Zed 10" } }), row("z2", 6, { owner: { name: "Zed 9" } })];

  it("go by name, case aside and numbers in order, ties newest first, no value last both ways", () => {
    expect(sortedChangeIds("owner", "asc", people)).toEqual(["a2", "a", "b", "z2", "z", "n"]);
    expect(sortedChangeIds("owner", "desc", people)).toEqual(["z", "z2", "b", "a2", "a", "n"]);
  });

  it("go by stage in a change's life", () => {
    const rows = [row("r", 1, { stage: "review" }), row("s", 2, { stage: "submission" }), row("u", 3, { stage: "uat" })];
    expect(sortedChangeIds("stage", "asc", rows)).toEqual(["s", "u", "r"]);
    expect(sortedChangeIds("stage", "desc", rows)).toEqual(["r", "u", "s"]);
  });

  it("go by a stage's date, with none last", () => {
    const rows = [row("late", 1, { stageSchedules: [dates("uat", { actualEnd: at("2031-05-01T00:00:00Z") })] }), row("none", 2), row("early", 3, { stageSchedules: [dates("uat", { actualEnd: at("2031-01-01T00:00:00Z") })] })];
    expect(sortedChangeIds("uatActualEnd", "asc", rows)).toEqual(["early", "late", "none"]);
    expect(sortedChangeIds("uatActualEnd", "desc", rows)).toEqual(["late", "early", "none"]);
  });

  it("keep the shared helpers working on their own", () => {
    expect(sortedIdsBy([{ id: "x", number: 1, value: 2 }, { id: "y", number: 2, value: null }, { id: "w", number: 3, value: 2 }], "asc")).toEqual(["w", "x", "y"]);
    expect(inIdOrder(["b", "a"], [{ id: "a" }, { id: "b" }])).toEqual([{ id: "b" }, { id: "a" }]);
  });
});

describe("the change list's columns", () => {
  it("offer the reference's other columns, off until picked", () => {
    const offered = LIST_COLUMN_SETS.changes.columns;
    const added = ["approval", "closureCode", "item", "maintenance", "nextReview", "reason", "retrospective", "subCategory", "uatScheduledStart", "uatScheduledEnd", "uatActualStart", "uatActualEnd", "releaseActualStart", "releaseActualEnd"];
    for (const key of added) expect(offered.find((c) => c.key === key)?.default).toBe(false);
    expect(chosenColumns("changes", {}).map((c) => c.key)).toEqual(["owner", "category", "priority", "changeType", "stage", "status", "workflow"]);
    expect(chosenColumns("changes", { changes: ["nextReview", "uatActualEnd"] }).map((c) => c.label)).toEqual(["Next review on", "UAT actual end"]);
  });
});
