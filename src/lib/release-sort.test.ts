// Phase 209: the release list's sorts and columns as the reference has them.
import { describe, expect, it } from "vitest";
import { chosenColumns, LIST_COLUMN_SETS } from "./list-columns";
import { orderFor, sortKeyOf } from "./list-table";
import { RELEASE_SORTS } from "./releases/list";
import { isReleaseComputedSort, linkedReleaseLabel, RELEASE_COMPUTED_SORTS, releaseSortValue, sortedReleaseIds, type ReleaseSortRow } from "./releases/sort";

const row = (id: string, number: number, extra: Partial<ReleaseSortRow> = {}): ReleaseSortRow => ({ id, number, ...extra });

describe("the release list's sort columns", () => {
  it("offer the reference's columns that have a field here", () => {
    const labels = Object.values(RELEASE_SORTS).map((c) => c.label);
    for (const label of [
      "Template",
      "Release ID",
      "Release requester",
      "Title",
      "Release engineer",
      "Urgency",
      "Group",
      "Reason for change",
      "Created time",
      "Item",
      "Release manager",
      "Impact",
      "Type",
      "Priority",
      "Scheduled end",
      "Site",
      "Completed time",
      "Stage",
      "Last updated time",
      "Risk",
      "Category",
      "Sub category",
      "Scheduled start",
      "Status",
      "Closure code",
    ])
      expect(labels).toContain(label);
    // Releases have no workflow or scope here.
    for (const label of ["Workflow", "Scope"]) expect(labels).not.toContain(label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("are each either worked out per release or a field the database sorts", () => {
    for (const key of RELEASE_COMPUTED_SORTS) expect(sortKeyOf(RELEASE_SORTS, key)).toBe(key);
    const byDatabase = Object.keys(RELEASE_SORTS).filter((k) => !isReleaseComputedSort(k));
    expect(byDatabase).toEqual(["number", "title", "created", "updated", "scheduledStart", "scheduledEnd", "completed", "status"]);
    expect(isReleaseComputedSort("toString")).toBe(false);
    expect(orderFor(RELEASE_SORTS.status, "asc")).toEqual([{ status: { name: "asc" } }, { number: "desc" }]);
  });
});

describe("a release's sort value", () => {
  it("is a trimmed name, or nothing", () => {
    expect(releaseSortValue("engineer", row("a", 1, { engineer: { name: "  Ann " } }))).toBe("Ann");
    expect(releaseSortValue("engineer", row("a", 1, { engineer: null }))).toBeNull();
    expect(releaseSortValue("type", row("a", 1, { type: { name: "Major" } }))).toBe("Major");
    expect(releaseSortValue("closureCode", row("a", 1, { closureCode: { name: " " } }))).toBeNull();
  });

  it("puts a ranked pick list in its Setup order and stages in a release's life", () => {
    const ranks = new Map([
      ["r-high", 0],
      ["r-low", 1],
    ]);
    expect(releaseSortValue("risk", row("a", 1, { riskId: "r-low" }), { ranks })).toBe(1);
    expect(releaseSortValue("urgency", row("a", 1, { urgencyId: null }), { ranks })).toBeNull();
    expect(releaseSortValue("stage", row("a", 1, { stage: "submission" }))).toBe(0);
    expect(releaseSortValue("stage", row("a", 1, { stage: "closure" }))).toBe(8);
    expect(releaseSortValue("stage", row("a", 1, { stage: "nowhere" }))).toBeNull();
  });
});

describe("sorting releases worked out per release", () => {
  it("go by name with no value last both ways, ties newest first", () => {
    const rows = [row("b", 2, { manager: { name: "bob" } }), row("n", 5, { manager: null }), row("a", 3, { manager: { name: "Ann" } }), row("a2", 4, { manager: { name: "ann" } })];
    expect(sortedReleaseIds("manager", "asc", rows)).toEqual(["a2", "a", "b", "n"]);
    expect(sortedReleaseIds("manager", "desc", rows)).toEqual(["b", "a2", "a", "n"]);
  });

  it("go by stage in a release's life", () => {
    const rows = [row("t", 1, { stage: "training" }), row("s", 2, { stage: "submission" }), row("d", 3, { stage: "development" })];
    expect(sortedReleaseIds("stage", "asc", rows)).toEqual(["s", "d", "t"]);
    expect(sortedReleaseIds("stage", "desc", rows)).toEqual(["t", "d", "s"]);
  });
});

describe("the release list's columns", () => {
  it("offer the reference's other columns, off until picked", () => {
    const offered = LIST_COLUMN_SETS.releases.columns;
    for (const key of ["closureCode", "item", "updated", "linked", "reason", "subCategory", "tasks"]) expect(offered.find((c) => c.key === key)?.default).toBe(false);
    expect(chosenColumns("releases", null).map((c) => c.key)).toEqual(["type", "stage", "status", "priority", "engineer", "scheduledEnd"]);
    expect(chosenColumns("releases", { releases: ["linked", "tasks"] }).map((c) => c.label)).toEqual(["Linked release", "Tasks"]);
  });

  it("say what a release is linked to, in the reference's words", () => {
    expect(linkedReleaseLabel({ parent: 1, subs: 0 }, "RL-")).toBe("Linked to RL-1");
    expect(linkedReleaseLabel({ parent: null, subs: 3 }, "RL-")).toBe("3 releases linked");
    expect(linkedReleaseLabel({ parent: null, subs: 1 }, "RL-")).toBe("1 release linked");
    expect(linkedReleaseLabel({ parent: 4, subs: 2 }, "RE-")).toBe("Linked to RE-4 · 2 releases linked");
    expect(linkedReleaseLabel({ parent: null, subs: 0 }, "RL-")).toBeNull();
    expect(linkedReleaseLabel(undefined, "RL-")).toBeNull();
  });
});
