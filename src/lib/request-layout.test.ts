import { describe, expect, it } from "vitest";
import { DEFAULT_PANEL_PROPERTIES, DEFAULT_REQUEST_LAYOUT, MAX_PANEL_PROPERTIES, PANEL_PROPERTIES, parseRequestLayout, requestLayoutFor, requestLayoutFromForm, splitTabs, tickedPanelProperties } from "./request-layout";

describe("request details page layout", () => {
  it("is today's page by default: every tab in view, in the reference's order", () => {
    expect(splitTabs(DEFAULT_REQUEST_LAYOUT)).toEqual({
      shown: ["conversations", "details", "approvals", "tasks", "history", "checklists", "reminders", "worklogs", "status-time", "announcements"],
      more: [],
    });
    expect(DEFAULT_REQUEST_LAYOUT.details).toEqual(["details", "problem", "changes", "projects", "assets"]);
    expect(DEFAULT_REQUEST_LAYOUT.pane).toEqual(["properties", "associations", "previous"]);
    expect(requestLayoutFor(null, { layout: null, allowPersonal: true })).toEqual(DEFAULT_REQUEST_LAYOUT);
  });

  it("keeps known keys once, the locked tabs first and in view, and adds keys a stored layout lacks", () => {
    const l = parseRequestLayout({ tabs: ["history", "nope", "details", "history", "tasks"], more: ["details", "tasks", "bogus"], pane: ["previous"] })!;
    expect(l.tabs.slice(0, 4)).toEqual(["conversations", "details", "history", "tasks"]);
    expect(l.tabs).toHaveLength(10);
    expect(new Set(l.tabs).size).toBe(10);
    expect(l.more).toEqual(["tasks"]);
    expect(l.pane).toEqual(["previous", "properties", "associations"]);
    expect(l.details).toEqual(DEFAULT_REQUEST_LAYOUT.details);
    expect(parseRequestLayout("junk")).toBeNull();
  });

  it("uses a personal layout only while personal layouts are allowed", () => {
    const mine = { tabs: ["tasks"], more: ["history"] };
    const org = { layout: { more: ["announcements"] }, allowPersonal: true };
    expect(requestLayoutFor(mine, org).more).toEqual(["history"]);
    expect(requestLayoutFor(mine, { ...org, allowPersonal: false }).more).toEqual(["announcements"]);
    expect(requestLayoutFor(null, org).more).toEqual(["announcements"]);
  });

  it("reads the form's order numbers and More boxes", () => {
    const form: Record<string, string> = { tab_worklogs: "1", tab_approvals: "5", more_worklogs: "on", more_details: "on", detail_assets: "1", pane_previous: "1", pane_properties: "2" };
    const l = requestLayoutFromForm((n) => form[n] ?? null);
    expect(l.tabs.slice(0, 4)).toEqual(["conversations", "details", "worklogs", "approvals"]);
    expect(l.more).toEqual(["worklogs"]);
    expect(l.details[0]).toBe("assets");
    expect(l.pane).toEqual(["previous", "properties", "associations"]);
  });

  it("shows today's panel properties unless a layout picks its own", () => {
    expect(DEFAULT_PANEL_PROPERTIES).toEqual([
      "requestId", "status", "lifeCycle", "priority", "technician", "groupSite", "tasks", "checklists", "reminders",
      "approvalStatus", "attachments", "dueBy", "worklogTimer", "sla", "responseDue", "resolutionDue", "pausedSince", "resolvedAt", "closedAt",
    ]);
    // A layout saved before properties could be chosen keeps today's; a stored choice is kept as it is.
    expect(parseRequestLayout({ tabs: [] })!.properties).toEqual(DEFAULT_PANEL_PROPERTIES);
    expect(parseRequestLayout({ properties: ["category", "nope", "status", "category"] })!.properties).toEqual(["category", "status"]);
    expect(parseRequestLayout({ properties: [] })!.properties).toEqual([]);
  });

  it("reads the panel's properties from the form: ticked ones, by place", () => {
    const form: Record<string, string> = {};
    PANEL_PROPERTIES.forEach(([k], i) => (form[`prop_${k}`] = String(i + 1)));
    for (const k of ["requestId", "status", "category"]) form[`propshow_${k}`] = "on";
    form.prop_category = "0";
    expect(requestLayoutFromForm((n) => form[n] ?? null).properties).toEqual(["category", "requestId", "status"]);
    // A form without the properties table keeps today's.
    expect(requestLayoutFromForm(() => null).properties).toEqual(DEFAULT_PANEL_PROPERTIES);
  });

  it("keeps additional fields as properties, by key", () => {
    expect(parseRequestLayout({ properties: ["cf.room", "status", "cf.Bad Key", "cf.room", "cf."] })!.properties).toEqual(["cf.room", "status"]);
    const form: Record<string, string> = { prop_requestId: "1", propshow_requestId: "on", "prop_cf.room": "0", "propshow_cf.room": "on", "propshow_cf.gone": "on" };
    // Only the fields offered (active ones) are read from the form.
    expect(requestLayoutFromForm((n) => form[n] ?? null, ["room"]).properties).toEqual(["cf.room", "requestId"]);
  });

  it("shows at most twenty properties (Phase 138)", () => {
    const many = [...PANEL_PROPERTIES.map(([k]) => k), "cf.a", "cf.b", "cf.c"];
    expect(many.length).toBeGreaterThan(MAX_PANEL_PROPERTIES);
    expect(parseRequestLayout({ properties: many })!.properties).toHaveLength(MAX_PANEL_PROPERTIES);
    expect(tickedPanelProperties(["propshow_a", "prop_a", "propshow_b", "tab_x"])).toBe(2);
  });
});
