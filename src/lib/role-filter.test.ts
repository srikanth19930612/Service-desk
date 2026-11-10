import { describe, expect, it } from "vitest";
import { hasRoleFilter, NO_ROLE_FILTER, parseRoleFilter, roleFilterFromForm, roleFilterWhere } from "./role-filter";

const form = (entries: [string, string][]) => ({
  get: (k: string) => entries.find(([n]) => n === k)?.[1] ?? null,
  getAll: (k: string) => entries.filter(([n]) => n === k).map(([, v]) => v),
});

describe("a role's user filter", () => {
  it("is none unless set, and reads only lists of ids and the VIP flag", () => {
    expect(parseRoleFilter(null)).toEqual(NO_ROLE_FILTER);
    expect(parseRoleFilter({ departmentIds: ["d1", "d1", 3, ""], vipOnly: "yes" })).toEqual({ departmentIds: ["d1"], siteIds: [], orgRoleIds: [], vipOnly: false });
    expect(hasRoleFilter(NO_ROLE_FILTER)).toBe(false);
    expect(roleFilterWhere(NO_ROLE_FILTER)).toBeNull();
  });

  it("asks for every condition set", () => {
    expect(roleFilterWhere({ departmentIds: ["d1"], siteIds: [], orgRoleIds: ["r1"], vipOnly: true })).toEqual({
      AND: [{ departmentId: { in: ["d1"] } }, { orgRoles: { some: { roleId: { in: ["r1"] } } } }, { isVip: true }],
    });
  });

  it("comes from the role page only when ticked", () => {
    expect(roleFilterFromForm(form([["filterSiteIds", "s1"]]))).toEqual(NO_ROLE_FILTER);
    expect(roleFilterFromForm(form([["useFilter", "on"], ["filterSiteIds", "s1"], ["filterSiteIds", "s2"], ["filterVip", "on"]]))).toEqual({ departmentIds: [], siteIds: ["s1", "s2"], orgRoleIds: [], vipOnly: true });
  });
});
