// Phase 379: favourite and pinned dashboards, as kept on the person's record.
import { describe, expect, it } from "vitest";
import { backTo, isDashboardRef, MAX_MARKED, marksOf, stillVisible, toggleMark } from "./marks";

const CUSTOM = "d:ckabcdefghij0123456789xy";

describe("favourite and pinned dashboards", () => {
  it("knows a dashboard's name: built-in keys and custom ones", () => {
    for (const v of ["helpdesk", "releases", CUSTOM]) expect(isDashboardRef(v), v).toBe(true);
    for (const v of ["", "nope", "d:", "d:../x", "constructor", "toString", 3, null]) expect(isDashboardRef(v), String(v)).toBe(false);
  });

  it("reads only well-formed names, once each, in order, and at most the limit", () => {
    expect(marksOf(null)).toEqual({ favourites: [], pinned: [] });
    expect(marksOf(["releases"])).toEqual({ favourites: [], pinned: [] });
    expect(marksOf({ favourites: ["releases", "bad", "releases", CUSTOM], pinned: "helpdesk" })).toEqual({ favourites: ["releases", CUSTOM], pinned: [] });
    const many = ["helpdesk", "problems", "changes", "assets", "projects", "releases", "software", "cmdb", "purchases", "contracts", CUSTOM];
    expect(marksOf({ pinned: many }).pinned).toEqual(many.slice(0, MAX_MARKED));
  });

  it("adds a dashboard at the end, takes it off again, and refuses one past the limit", () => {
    let m = marksOf({});
    m = toggleMark(m, "favourites", "releases").marks;
    m = toggleMark(m, "favourites", CUSTOM).marks;
    expect(m.favourites).toEqual(["releases", CUSTOM]);
    expect(m.pinned).toEqual([]);
    m = toggleMark(m, "favourites", "releases").marks;
    expect(m.favourites).toEqual([CUSTOM]);
    const full = marksOf({ pinned: ["helpdesk", "problems", "changes", "assets", "projects", "releases", "software", "cmdb", "purchases", "contracts"] });
    expect(toggleMark(full, "pinned", CUSTOM)).toEqual({ marks: full, full: true });
    // Taking one off a full list still works.
    expect(toggleMark(full, "pinned", "cmdb").marks.pinned).toHaveLength(MAX_MARKED - 1);
  });

  it("drops dashboards the person can no longer see", () => {
    expect(stillVisible(["releases", CUSTOM, "helpdesk"], new Set(["helpdesk", "releases"]))).toEqual(["releases", "helpdesk"]);
  });

  it("goes back only to a dashboard address on this site", () => {
    expect(backTo("/dashboard?dashboard=releases&site=x")).toBe("/dashboard?dashboard=releases&site=x");
    expect(backTo("/dashboard")).toBe("/dashboard");
    expect(backTo("/dashboard?dashboard=releases&full=pinned")).toBe("/dashboard?dashboard=releases");
    for (const v of ["//evil.example", "/\\evil.example", "https://evil.example/", "/requests?x=1", "javascript:alert(1)", undefined]) expect(backTo(v), String(v)).toBe("/dashboard");
  });
});
