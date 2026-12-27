import { describe, expect, it } from "vitest";
import { editorCandidatesWhere, ownCompany, PEOPLE_SCOPES, peopleInScope } from "./portal-scope";

// Phase 254: the reference's six portal scopes. Phase 500: and the requesters of the same customer.
const me = { id: "me", departmentId: "d1", siteId: "s1", customerId: "c1" };
// Phase 505: whichever choice, only the person's own company.
const ours = { OR: [{ customerId: "c1" }, { customerId: null, site: { customerId: "c1" } }] };

describe("portal scopes", () => {
  it("offers the reference's six choices in its order, and the same customer", () => {
    expect(Object.values(PEOPLE_SCOPES)).toEqual(["Requesters in same department", "Requesters in same site", "Requesters of the same customer", "All requesters", "Users in same department", "Users in same site", "All users"]);
  });

  it("limits requester scopes to requesters, and user scopes to anyone", () => {
    expect(peopleInScope(me, "requesters_department")).toEqual({ isActive: true, NOT: { id: "me" }, userType: "REQUESTER", departmentId: "d1", AND: [ours] });
    expect(peopleInScope(me, "requesters_site")).toEqual({ isActive: true, NOT: { id: "me" }, userType: "REQUESTER", siteId: "s1", AND: [ours] });
    expect(peopleInScope(me, "requesters_customer")).toEqual({ isActive: true, NOT: { id: "me" }, userType: "REQUESTER", customerId: "c1", AND: [ours] });
    expect(peopleInScope(me, "requesters_all")).toEqual({ isActive: true, NOT: { id: "me" }, userType: "REQUESTER", AND: [ours] });
    expect(peopleInScope(me, "department")).toEqual({ isActive: true, NOT: { id: "me" }, departmentId: "d1", AND: [{ OR: [ours, { userType: "TECHNICIAN" }] }] });
    expect(peopleInScope(me, "site")).toEqual({ isActive: true, NOT: { id: "me" }, siteId: "s1", AND: [{ OR: [ours, { userType: "TECHNICIAN" }] }] });
    expect(peopleInScope(me, "all")).toEqual({ isActive: true, NOT: { id: "me" }, AND: [{ OR: [ours, { userType: "TECHNICIAN" }] }] });
  });

  it("takes the company from the site when the person names none, and keeps those of no company together", () => {
    expect(ownCompany({ customerId: null, site: { customerId: "c1" } })).toEqual(ours);
    expect(ownCompany({ customerId: "c1", site: { customerId: "c2" } })).toEqual(ours);
    for (const site of [undefined, null, { customerId: null }]) expect(ownCompany({ customerId: null, site })).toEqual({ customerId: null, OR: [{ siteId: null }, { site: { customerId: null } }] });
  });

  it("covers nobody when the scope needs a department, site or customer the requester lacks", () => {
    const loose = { id: "me", departmentId: null, siteId: null, customerId: null };
    for (const s of ["requesters_department", "department", "requesters_site", "site", "requesters_customer"] as const) expect(peopleInScope(loose, s)).toBeNull();
    expect(peopleInScope(loose, "requesters_all")).not.toBeNull();
  });

  it("never offers technicians as editors", () => {
    expect(editorCandidatesWhere(me, "all")).toEqual({ AND: [{ isActive: true, NOT: { id: "me" }, AND: [{ OR: [ours, { userType: "TECHNICIAN" }] }] }, { userType: { not: "TECHNICIAN" } }] });
  });
});
