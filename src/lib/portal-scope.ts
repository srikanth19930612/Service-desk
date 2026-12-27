// Phase 254: who a requester may involve in the portal, as the reference's Requester Portal
// Settings offer it ("List recipients from", "Requester can create requests on behalf of"):
// requesters or users (technicians too), in the same department, the same site, or everywhere.
// Phase 500: or the requesters of the same customer, the choice for a desk that serves several.
// Pure: the people a scope covers, as a query condition.
import type { Prisma } from "@/generated/prisma/client";

/** The scopes, in the reference's order. The plain ones (users) were ours before Phase 254. */
export const PEOPLE_SCOPES = {
  requesters_department: "Requesters in same department",
  requesters_site: "Requesters in same site",
  requesters_customer: "Requesters of the same customer",
  requesters_all: "All requesters",
  department: "Users in same department",
  site: "Users in same site",
  all: "All users",
} as const;
export type PeopleScope = keyof typeof PEOPLE_SCOPES;
export const PEOPLE_SCOPE_KEYS = Object.keys(PEOPLE_SCOPES) as [PeopleScope, ...PeopleScope[]];

type Profile = { id: string; departmentId: string | null; siteId: string | null; customerId: string | null; site?: { customerId: string | null } | null };
type Reach = "department" | "site" | "customer" | "all";

/**
 * Phase 505: the people of the requester's own company: the customer on the person, else their
 * site's; someone of no customer has those of no customer. A department or "everyone" may hold
 * people of several customers, and one customer's people are never shown to another's.
 */
export function ownCompany(profile: Pick<Profile, "customerId" | "site">): Prisma.UserWhereInput {
  const company = profile.customerId ?? profile.site?.customerId ?? null;
  return company ? { OR: [{ customerId: company }, { customerId: null, site: { customerId: company } }] } : { customerId: null, OR: [{ siteId: null }, { site: { customerId: null } }] };
}

/** Active people in a requester's scope (not themself); null when the scope needs a department, site or customer they lack. */
export function peopleInScope(profile: Profile, scope: PeopleScope): Prisma.UserWhereInput | null {
  const requestersOnly = scope.startsWith("requesters_");
  const reach = scope.replace(/^requesters_/, "") as Reach;
  if (reach === "department" && !profile.departmentId) return null;
  if (reach === "site" && !profile.siteId) return null;
  if (reach === "customer" && !profile.customerId) return null;
  // Every reach is named, so one added later cannot fall through to "everyone".
  const area: Record<Reach, Prisma.UserWhereInput> = { department: { departmentId: profile.departmentId }, site: { siteId: profile.siteId }, customer: { customerId: profile.customerId }, all: {} };
  return {
    isActive: true,
    NOT: { id: profile.id },
    ...(requestersOnly ? { userType: "REQUESTER" as const } : {}),
    ...area[reach],
    // The choices of "users" name technicians as well: they work for every customer.
    AND: [requestersOnly ? ownCompany(profile) : { OR: [ownCompany(profile), { userType: "TECHNICIAN" }] }],
  };
}

/** People a requester may name as a request's editor: those they may involve, not technicians. */
export function editorCandidatesWhere(profile: Profile, scope: PeopleScope): Prisma.UserWhereInput | null {
  const people = peopleInScope(profile, scope);
  return people ? { AND: [people, { userType: { not: "TECHNICIAN" } }] } : null;
}
