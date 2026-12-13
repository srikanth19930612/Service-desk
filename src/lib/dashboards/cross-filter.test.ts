// Phase 386: which numbers can filter the dashboard, and reading the filters back.
import { describe, expect, it } from "vitest";
import { crossFilterOf, crossFiltersIn } from "./cross-filter";

describe("cross-filtering", () => {
  it("takes one priority or one technician from a list link", () => {
    expect(crossFilterOf("/requests?priority=p1&site=s1&range=all")).toEqual({ key: "priority", value: "p1" });
    expect(crossFilterOf("/requests?view=open&technician=none&range=all")).toEqual({ key: "technician", value: "none" });
  });
  it("refuses links narrowed by anything else, two filters, or another view", () => {
    expect(crossFilterOf("/requests?view=overdue&technician=t1&range=all")).toBeNull();
    expect(crossFilterOf("/requests?view=all&created=2026-12-01&range=all")).toBeNull();
    expect(crossFilterOf("/requests?priority=p1&technician=t1")).toBeNull();
    expect(crossFilterOf("/requests?adv=%7B%7D&range=all")).toBeNull();
    expect(crossFilterOf("/requests?view=open&range=all")).toBeNull();
    expect(crossFilterOf("/changes?priority=p1")).toBeNull();
    expect(crossFilterOf("/requests?priority=a%20b")).toBeNull();
  });
  it("leaves out a filter the dashboard already has", () => {
    expect(crossFilterOf("/requests?priority=p1&technician=t1", { priority: "p1" })).toEqual({ key: "technician", value: "t1" });
    expect(crossFilterOf("/requests?priority=p1", { priority: "p1" })).toBeNull();
  });
  it("reads well-formed filters from Home's address", () => {
    expect(crossFiltersIn({ priority: "p1", technician: ["a", "b"], site: "s" })).toEqual({ priority: "p1" });
    expect(crossFiltersIn({ technician: "<x>" })).toEqual({});
  });
});
