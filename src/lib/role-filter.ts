// "Filter users based on criteria" on a change or release role (the reference's): who may be
// given the role, by department, site, organization role and VIP. Every condition set must
// hold; a role without one is open to everyone its "played by" allows. Pure but for the type.
import type { Prisma } from "@/generated/prisma/client";

export type RoleFilter = { departmentIds: string[]; siteIds: string[]; orgRoleIds: string[]; vipOnly: boolean };
export const NO_ROLE_FILTER: RoleFilter = { departmentIds: [], siteIds: [], orgRoleIds: [], vipOnly: false };

const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0))].slice(0, 200) : []);

/** A stored filter made whole; anything else is no filter. */
export function parseRoleFilter(json: unknown): RoleFilter {
  if (!json || typeof json !== "object") return NO_ROLE_FILTER;
  const o = json as Record<string, unknown>;
  return { departmentIds: ids(o.departmentIds), siteIds: ids(o.siteIds), orgRoleIds: ids(o.orgRoleIds), vipOnly: o.vipOnly === true };
}

export const hasRoleFilter = (f: RoleFilter) => Boolean(f.departmentIds.length || f.siteIds.length || f.orgRoleIds.length || f.vipOnly);

/** The people the filter lets play the role, as a user condition; null when it lets anyone. */
export function roleFilterWhere(f: RoleFilter): Prisma.UserWhereInput | null {
  if (!hasRoleFilter(f)) return null;
  return {
    AND: [
      ...(f.departmentIds.length ? [{ departmentId: { in: f.departmentIds } }] : []),
      ...(f.siteIds.length ? [{ siteId: { in: f.siteIds } }] : []),
      ...(f.orgRoleIds.length ? [{ orgRoles: { some: { roleId: { in: f.orgRoleIds } } } }] : []),
      ...(f.vipOnly ? [{ isVip: true }] : []),
    ],
  };
}

/** The role page's filter: "useFilter" ticked, then the lists picked and the VIP box. */
export function roleFilterFromForm(formData: { get: (k: string) => unknown; getAll: (k: string) => unknown[] }): RoleFilter {
  if (formData.get("useFilter") !== "on") return NO_ROLE_FILTER;
  return parseRoleFilter({
    departmentIds: formData.getAll("filterDepartmentIds").map(String),
    siteIds: formData.getAll("filterSiteIds").map(String),
    orgRoleIds: formData.getAll("filterOrgRoleIds").map(String),
    vipOnly: formData.get("filterVip") === "on",
  });
}
