// Phase 357: which requests besides their own a person may read in the portal. The reference sets
// this per requester (their own only, their department's, their site's, their department's across
// all sites); ours had one desk-wide switch (Setup > Portal settings, "requests raised in their
// department"). A person's own setting (User.requestViewScope), when set, takes that switch's place.
// Pure: the scope in force for a person, and the requests it adds, as a query condition.
// portalVisibleWhere and colleagueRequests (src/lib/portal.ts) are the only readers of the result.
import type { Prisma } from "@/generated/prisma/client";

/** The stored values, with the words the user's form shows for them. */
export const REQUEST_VIEW_SCOPES = {
  own: "Their own requests only",
  department_site: "Their department's requests at their site",
  department: "Their department's requests at all sites",
  site: "All requests of their site",
} as const;
export type RequestViewScope = keyof typeof REQUEST_VIEW_SCOPES;
export const REQUEST_VIEW_SCOPE_KEYS = Object.keys(REQUEST_VIEW_SCOPES) as [RequestViewScope, ...RequestViewScope[]];

/** The scopes that add requests to a person's own. */
export type WiderScope = Exclude<RequestViewScope, "own">;

/** What the scope is read from: columns of the person's own row. */
export const VIEW_SCOPE_SELECT = { userType: true, requestViewScope: true, departmentId: true, siteId: true } as const;
export type ViewScopePerson = { userType: "REQUESTER" | "TECHNICIAN"; requestViewScope: string | null; departmentId: string | null; siteId: string | null };

/**
 * A stored setting as one of the four, or null when it is not set. A value that is not one of the
 * four reads as the narrowest scope, never as "not set" (which could be wider).
 */
export function storedViewScope(v: string | null | undefined): RequestViewScope | null {
  if (v === null || v === undefined || v === "") return null;
  return Object.hasOwn(REQUEST_VIEW_SCOPES, v) ? (v as RequestViewScope) : "own";
}

/**
 * What the user's form stores: a requester's choice, and nothing for a technician (a requester who
 * is made a technician there loses theirs).
 */
export function viewScopeToStore(userType: ViewScopePerson["userType"], chosen: RequestViewScope | null): RequestViewScope | null {
  return userType === "REQUESTER" ? chosen : null;
}

/**
 * The scope in force for a person. Their own setting when they are a requester and it is set;
 * otherwise the portal setting: their department's requests (at all sites, as that switch has
 * always read) when it is on, their own only when it is off. A technician using the portal follows
 * the portal setting whatever their row holds (the form clears it, an import or a sync may not).
 */
export function viewScopeInForce(person: ViewScopePerson, departmentSwitch: boolean): RequestViewScope {
  const own = person.userType === "REQUESTER" ? storedViewScope(person.requestViewScope) : null;
  return own ?? (departmentSwitch ? "department" : "own");
}

/**
 * The requests a person's scope adds to their own, or null when it adds none: the scope is their
 * own only, or it needs a department or a site the person does not have. "The request's department
 * and site" are the request's own Department and Site fields (Request.departmentId, the field the
 * portal setting has always compared, and Request.siteId), each compared with the person's own.
 * Whether a request is in the trash is not decided here: the callers leave the trash out.
 */
export function widerRequests(person: ViewScopePerson, departmentSwitch: boolean): { scope: WiderScope; where: Prisma.RequestWhereInput } | null {
  const scope = viewScopeInForce(person, departmentSwitch);
  const { departmentId, siteId } = person;
  switch (scope) {
    case "own":
      return null;
    case "department":
      return departmentId ? { scope, where: { departmentId } } : null;
    case "department_site":
      return departmentId && siteId ? { scope, where: { departmentId, siteId } } : null;
    case "site":
      return siteId ? { scope, where: { siteId } } : null;
  }
}

/** The request list's view of the colleagues' requests: its key in the address, its name, its empty text. */
export const WIDER_VIEW: Record<WiderScope, { tab: "department" | "site"; label: string; empty: string }> = {
  department: { tab: "department", label: "My department's requests", empty: "No other requests from your department." },
  department_site: { tab: "department", label: "My department's requests at my site", empty: "No other requests from your department at your site." },
  site: { tab: "site", label: "My site's requests", empty: "No other requests from your site." },
};
