import { describe, expect, it } from "vitest";
import { resolveLook } from "./appearance";
import { arrangeTabs, canOpenTab, navLayoutFromForm, NAV_TABS, parseNavLayout } from "./nav-tabs";

const tabs = [{ href: "/" }, { href: "/requests" }, { href: "/problems" }, { href: "/reports" }];

describe("navigation tabs", () => {
  it("orders tabs, puts unnamed ones after the tab they follow, and moves chosen ones under More", () => {
    expect(arrangeTabs(tabs, null)).toEqual({ main: tabs, more: [] });
    const r = arrangeTabs(tabs, { order: ["/reports", "/"], more: ["/problems", "/"] });
    expect(r.main.map((t) => t.href)).toEqual(["/reports", "/", "/requests"]);
    expect(r.more.map((t) => t.href)).toEqual(["/problems"]);
  });

  it("keeps Home and Requests in view whatever a saved arrangement says", () => {
    const r = arrangeTabs(tabs, { order: ["/", "/requests", "/problems", "/reports"], more: ["/requests", "/reports"] });
    expect(r.main.map((t) => t.href)).toEqual(["/", "/requests", "/problems"]);
    expect(r.more.map((t) => t.href)).toEqual(["/reports"]);
    const fd = new FormData();
    fd.set("more_/requests", "on");
    fd.set("more_/reports", "on");
    expect(navLayoutFromForm(fd).more).toEqual(["/reports"]);
  });

  it("places a tab added after an arrangement was saved where it goes by default", () => {
    // Saved before Requesters existed, with Reports moved to the front.
    const saved = { order: ["/reports", "/", "/requests", "/approvals", "/activities", "/problems", "/changes", "/releases", "/solutions", "/assets", "/cmdb", "/operations"], more: [] };
    const hrefs = arrangeTabs(NAV_TABS, saved).main.map((t) => t.href);
    expect(hrefs.slice(0, 7)).toEqual(["/reports", "/", "/dashboard", "/requests", "/approvals", "/activities", "/requesters"]);
  });

  it("reads the arrangement form and ignores empty layouts", () => {
    const fd = new FormData();
    NAV_TABS.forEach((t, i) => fd.set(`pos_${t.href}`, String(i + 1)));
    fd.set("pos_/", "2");
    fd.set("pos_/reports", "1");
    fd.set("more_/cmdb", "on");
    fd.set("more_/", "on");
    const layout = navLayoutFromForm(fd);
    expect(layout.order[0]).toBe("/reports");
    expect(layout.more).toEqual(["/cmdb"]);
    expect(parseNavLayout({ order: [], more: [] })).toBeNull();
    expect(parseNavLayout("junk")).toBeNull();
  });

  it("shows the Requesters tab in the main row only to those who may manage users", () => {
    const tab = (href: string) => NAV_TABS.find((t) => t.href === href)!;
    const requesters = tab("/requesters");
    expect(requesters.label).toBe("Requesters");
    // In the main row by default, after Activities.
    expect(arrangeTabs(NAV_TABS, null).main.map((t) => t.href).slice(0, 6)).toEqual(["/", "/dashboard", "/requests", "/approvals", "/activities", "/requesters"]);
    const grants = (list: string[]) => (module: string, action: string) => list.includes(`${module}:${action}`);
    expect(canOpenTab(requesters, grants(["admin.users:manage"]))).toBe(true);
    // Viewing requests, or a "view" right on users, is not enough: the list lets people be changed.
    expect(canOpenTab(requesters, grants(["requests:view", "admin.users:view"]))).toBe(false);
    expect(canOpenTab(tab("/requests"), grants(["requests:view"]))).toBe(true);
    expect(canOpenTab(tab("/operations"), grants(["projects:view"]))).toBe(true);
    expect(canOpenTab(tab("/"), grants([]))).toBe(true);
  });

  it("shows the Automation manager to administrators of the whole desk only (Phase 513)", () => {
    const automation = NAV_TABS.find((t) => t.href === "/automation")!;
    const asked: unknown[] = [];
    expect(canOpenTab(automation, (...a) => (asked.push(a), true))).toBe(true);
    expect(asked).toEqual([["admin.automation", "manage", true]]);
    expect(canOpenTab(automation, (_m, _a, wholeDesk) => !wholeDesk)).toBe(false);
  });
});

describe("appearance", () => {
  const org = { theme: "dark", accent: "teal", fontSize: "large", allowPersonal: true };
  it("uses the person's own choices when allowed, else the organisation's", () => {
    expect(resolveLook({ uiTheme: "light", uiAccent: null, uiFontSize: null }, org)).toEqual({ theme: "light", accent: "teal", fontSize: "large" });
    expect(resolveLook({ uiTheme: "light", uiAccent: "rose", uiFontSize: "small" }, { ...org, allowPersonal: false })).toEqual({ theme: "dark", accent: "teal", fontSize: "large" });
    expect(resolveLook(null, org)).toEqual({ theme: "dark", accent: "teal", fontSize: "large" });
  });
});
