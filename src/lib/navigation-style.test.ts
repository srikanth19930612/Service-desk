import { describe, expect, it } from "vitest";
import { navBackgroundOf, navStyleOf, resolveNav } from "./appearance";

describe("navigation style", () => {
  const org = { navStyle: "topbar", navBackground: "white", allowPersonal: true };

  it("follows the person's choice when allowed, else the organisation's", () => {
    expect(resolveNav({ uiNav: "lite", uiNavBg: null }, org)).toEqual({ style: "lite", background: "white" });
    expect(resolveNav({ uiNav: null, uiNavBg: "charcoal" }, org)).toEqual({ style: "topbar", background: "charcoal" });
    expect(resolveNav({ uiNav: "lite", uiNavBg: "charcoal" }, { ...org, allowPersonal: false })).toEqual({ style: "topbar", background: "white" });
    expect(resolveNav(null, org)).toEqual({ style: "topbar", background: "white" });
  });

  it("reads unknown values as the standard sidebar on charcoal", () => {
    expect(navStyleOf("floating")).toBe("sidebar");
    expect(navBackgroundOf(undefined)).toBe("charcoal");
    expect(resolveNav({ uiNav: "bogus", uiNavBg: "pink" }, { navStyle: "x", navBackground: "y", allowPersonal: true })).toEqual({ style: "sidebar", background: "charcoal" });
  });
});
