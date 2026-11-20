// Phase 254: who a requester may involve in the portal, as the reference's Requester Portal
// Settings offer it ("List recipients from", "Requester can create requests on behalf of"):
// requesters or users (technicians too), in the same department, the same site, or everywhere.
// Pure: the people a scope covers, as a query condition.
import type { Prisma } from "@/generated/prisma/client";

/** The scopes, in the reference's order. The plain ones (users) were ours before Phase 254. */
export const PEOPLE_SCOPES = {
  requesters_department: "Requesters in same department",
  requesters_site: "Requesters in same site",
  requesters_all: "All requesters",
  department: "Users in same department",
  site: "Users in same site",
  all: "All users",
} as const;
export type PeopleScope = keyof typeof PEOPLE_SCOPES;
export const PEOPLE_SCOPE_KEYS = Object.keys(PEOPLE_SCOPES) as [PeopleScope, ...PeopleScope[]];

type Profile = { id: string; departmentId: string | null; siteId: string | null };

/** Active people in a requester's scope (not themself); null when the scope needs a department or site they lack. */
export function peopleInScope(profile: Profile, scope: PeopleScope): Prisma.UserWhereInput | null {
  const requestersOnly = scope.startsWith("requesters_");
  const reach = scope.replace(/^requesters_/, "") as "department" | "site" | "all";
  if (reach === "department" && !profile.departmentId) return null;
  if (reach === "site" && !profile.siteId) return null;
  return {
    isActive: true,
    NOT: { id: profile.id },
    ...(requestersOnly ? { userType: "REQUESTER" as const } : {}),
    ...(reach === "department" ? { departmentId: profile.departmentId } : reach === "site" ? { siteId: profile.siteId } : {}),
  };
}

/** People a requester may name as a request's editor: those they may involve, not technicians. */
export function editorCandidatesWhere(profile: Profile, scope: PeopleScope): Prisma.UserWhereInput | null {
  const people = peopleInScope(profile, scope);
  return people ? { AND: [people, { userType: { not: "TECHNICIAN" } }] } : null;
}
