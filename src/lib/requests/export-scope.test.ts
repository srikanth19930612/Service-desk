// Phase 233: which requests the request list's Data export (CSV) takes.
import { describe, expect, it } from "vitest";
import { EXPORT_SCOPES, exportHref, exportRequestOf, MAX_SELECTED } from "./export-scope";

const sp = (q: string) => new URLSearchParams(q);

describe("the request list's data export", () => {
  it("offers the reference's three choices, the current view as before", () => {
    expect(Object.values(EXPORT_SCOPES)).toEqual(["All data (up to 10,000 records)", "All data from the current view", "Selected data from the current view"]);
    expect(exportRequestOf(sp("view=mine&q=vpn&sort=status&dir=asc"))).toEqual({ scope: "view", query: { view: "mine", q: "vpn", sort: "status", dir: "asc" }, ids: [] });
    expect(exportRequestOf(sp("scope=nonsense&view=overdue")).scope).toBe("view");
  });

  it("reads all data as every request, whatever the view", () => {
    expect(exportRequestOf(sp("scope=all&view=mine&q=vpn&ids=a1"))).toEqual({ scope: "all", query: { view: "all" }, ids: [] });
  });

  it("reads the ticked requests within the current view, once each and well formed", () => {
    const read = exportRequestOf(sp("view=mine&scope=selected&ids=abc1&ids=abc1&ids=x%20y&ids=def2"));
    expect(read).toEqual({ scope: "selected", query: { view: "mine" }, ids: ["abc1", "def2"] });
    const many = Array.from({ length: MAX_SELECTED + 5 }, (_, i) => `id${i}`);
    expect(exportRequestOf(sp(`scope=selected&${many.map((id) => `ids=${id}`).join("&")}`)).ids).toHaveLength(MAX_SELECTED);
  });

  it("writes each choice's address from the view's query", () => {
    expect(exportHref("view", "?view=mine&q=vpn")).toBe("/requests/export?view=mine&q=vpn");
    expect(exportHref("view", "")).toBe("/requests/export");
    expect(exportHref("all", "?view=mine")).toBe("/requests/export?scope=all");
    expect(exportHref("selected", "?view=mine", ["a1", "b2"])).toBe("/requests/export?view=mine&scope=selected&ids=a1&ids=b2");
    // Round trip.
    expect(exportRequestOf(new URL(`http://x${exportHref("selected", "?view=mine", ["a1"])}`).searchParams)).toEqual({ scope: "selected", query: { view: "mine" }, ids: ["a1"] });
  });
});
