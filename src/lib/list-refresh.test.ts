// Phase 193: Table settings' refresh frequency, as the reference has it (Never, 3, 5, 10, 15 and
// 30 minutes), kept per person and per list; and when a refresh that comes due has to wait.
import { describe, expect, it } from "vitest";
import { LIST_COLUMN_SETS } from "@/lib/list-columns";
import { isRefreshList, REFRESH_LISTS, REFRESH_MINUTES, refreshFor, refreshLabel, refreshMinutes, refreshWaits, withRefresh } from "@/lib/list-refresh";

describe("the choices", () => {
  it("are the reference's, Never first", () => {
    expect(REFRESH_MINUTES.map(refreshLabel)).toEqual(["Never", "3 minutes", "5 minutes", "10 minutes", "15 minutes", "30 minutes"]);
  });

  it("read from a form or the store, and nothing else", () => {
    expect(refreshMinutes("5")).toBe(5);
    expect(refreshMinutes(" 30 ")).toBe(30);
    expect(refreshMinutes(15)).toBe(15);
    expect(refreshMinutes("0")).toBe(0);
    for (const bad of ["4", "1", "60", "-3", "3.0", "3 minutes", "", null, undefined, 180000, NaN, {}, [5]]) expect(refreshMinutes(bad)).toBeNull();
  });
});

describe("the lists", () => {
  it("are the ones with Table settings, each also a column list but the request list (its own columns)", () => {
    expect([...REFRESH_LISTS].sort()).toEqual(["changes", "cmdb", "problems", "projectMilestones", "projectTasks", "projects", "purchases", "releases", "requests", "solutions"]);
    for (const list of REFRESH_LISTS) if (list !== "requests") expect(Object.hasOwn(LIST_COLUMN_SETS, list)).toBe(true);
    expect(isRefreshList("projects")).toBe(true);
    // Phase 213: the request list got Table settings, refresh included.
    expect(isRefreshList("requests")).toBe(true);
    // Phase 407: and the CMDB list.
    expect(isRefreshList("cmdb")).toBe(true);
    // Phase 408: and the solution list.
    expect(isRefreshList("solutions")).toBe(true);
    for (const bad of ["contracts", "activities", "toString", "", null]) expect(isRefreshList(bad)).toBe(false);
  });
});

describe("each person's choice", () => {
  it("is Never for a list they never chose for, or a stored value that is not a choice", () => {
    expect(refreshFor(null, "projects")).toBe(0);
    expect(refreshFor({}, "projects")).toBe(0);
    expect(refreshFor({ problems: 5 }, "projects")).toBe(0);
    expect(refreshFor({ projects: 7 }, "projects")).toBe(0);
    expect(refreshFor({ projects: "5" }, "projects")).toBe(5);
    expect(refreshFor([5], "projects")).toBe(0);
    expect(refreshFor("5", "projects")).toBe(0);
  });

  it("is kept per list: changing one leaves the others, Never leaves the list out, and junk is dropped", () => {
    const one = withRefresh(null, "projects", 3);
    expect(one).toEqual({ projects: 3 });
    const two = withRefresh(one, "purchases", 30);
    expect(two).toEqual({ projects: 3, purchases: 30 });
    expect(refreshFor(two, "projects")).toBe(3);
    expect(withRefresh(two, "projects", 0)).toEqual({ purchases: 30 });
    expect(withRefresh({ projects: 99, contracts: 5, toString: 3, problems: 10 }, "changes", 15)).toEqual({ problems: 10, changes: 15 });
  });
});

describe("a refresh that comes due", () => {
  const calm = { hidden: false, menuOpen: false, selected: false, typing: false };

  it("runs when nothing is going on", () => {
    expect(refreshWaits(calm)).toBe(false);
  });

  it("waits while the tab is in the background, a menu is open, rows are ticked or someone is typing", () => {
    for (const k of ["hidden", "menuOpen", "selected", "typing"] as const) expect(refreshWaits({ ...calm, [k]: true })).toBe(true);
  });
});
