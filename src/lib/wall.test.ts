// Phase 370: the wall screen's refresh choices and address.
import { describe, expect, it } from "vitest";
import { DEFAULT_REFRESH, parseRefresh, REFRESH_CHOICES, wallHref } from "./wall";

describe("wall screen", () => {
  it("reads only the offered refresh choices", () => {
    expect(parseRefresh(undefined)).toBe(DEFAULT_REFRESH);
    expect(parseRefresh("0")).toBe(0);
    expect(parseRefresh("30")).toBe(30);
    expect(parseRefresh("1800")).toBe(1800);
    for (const bad of ["5", "31", "-30", "30.0", "abc", "99999", ["30"]]) expect(parseRefresh(bad)).toBe(DEFAULT_REFRESH);
    expect(REFRESH_CHOICES.map((c) => c.seconds)).toEqual([0, 30, 60, 120, 300, 600, 900, 1800]);
  });

  it("keeps the dashboard, site, group (where it has one) and a refresh other than the default", () => {
    expect(wallHref("helpdesk")).toBe("/wall");
    expect(wallHref("helpdesk", { site: "s1", group: "none", refresh: 30 })).toBe("/wall?site=s1&group=none&refresh=30");
    expect(wallHref("assets", { site: "s1", group: "g1", refresh: DEFAULT_REFRESH })).toBe("/wall?dashboard=assets&site=s1");
    expect(wallHref("problems", { site: "a b", group: "g/1" })).toBe("/wall?dashboard=problems");
  });
});
