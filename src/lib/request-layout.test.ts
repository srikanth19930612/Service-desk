import { describe, expect, it } from "vitest";
import { DEFAULT_REQUEST_LAYOUT, parseRequestLayout, requestLayoutFor, requestLayoutFromForm, splitTabs } from "./request-layout";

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
});
