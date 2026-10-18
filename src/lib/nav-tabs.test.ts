import { describe, expect, it } from "vitest";
import { resolveLook } from "./appearance";
import { arrangeTabs, navLayoutFromForm, NAV_TABS, parseNavLayout } from "./nav-tabs";

const tabs = [{ href: "/" }, { href: "/requests" }, { href: "/problems" }, { href: "/reports" }];

describe("navigation tabs", () => {
  it("orders tabs, keeps unknown ones at the end and moves chosen ones under More", () => {
    expect(arrangeTabs(tabs, null)).toEqual({ main: tabs, more: [] });
    const r = arrangeTabs(tabs, { order: ["/reports", "/"], more: ["/problems", "/"] });
    expect(r.main.map((t) => t.href)).toEqual(["/reports", "/", "/requests"]);
    expect(r.more.map((t) => t.href)).toEqual(["/problems"]);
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
});

describe("appearance", () => {
  const org = { theme: "dark", accent: "teal", fontSize: "large", allowPersonal: true };
  it("uses the person's own choices when allowed, else the organisation's", () => {
    expect(resolveLook({ uiTheme: "light", uiAccent: null, uiFontSize: null }, org)).toEqual({ theme: "light", accent: "teal", fontSize: "large" });
    expect(resolveLook({ uiTheme: "light", uiAccent: "rose", uiFontSize: "small" }, { ...org, allowPersonal: false })).toEqual({ theme: "dark", accent: "teal", fontSize: "large" });
    expect(resolveLook(null, org)).toEqual({ theme: "dark", accent: "teal", fontSize: "large" });
  });
});
