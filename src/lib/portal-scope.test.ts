import { describe, expect, it } from "vitest";
import { editorCandidatesWhere, PEOPLE_SCOPES, peopleInScope } from "./portal-scope";

// Phase 254: the reference's six portal scopes.
const me = { id: "me", departmentId: "d1", siteId: "s1" };

describe("portal scopes", () => {
  it("offers the reference's six choices in its order", () => {
    expect(Object.values(PEOPLE_SCOPES)).toEqual(["Requesters in same department", "Requesters in same site", "All requesters", "Users in same department", "Users in same site", "All users"]);
  });

  it("limits requester scopes to requesters, and user scopes to anyone", () => {
    expect(peopleInScope(me, "requesters_department")).toEqual({ isActive: true, NOT: { id: "me" }, userType: "REQUESTER", departmentId: "d1" });
    expect(peopleInScope(me, "requesters_site")).toEqual({ isActive: true, NOT: { id: "me" }, userType: "REQUESTER", siteId: "s1" });
    expect(peopleInScope(me, "requesters_all")).toEqual({ isActive: true, NOT: { id: "me" }, userType: "REQUESTER" });
    expect(peopleInScope(me, "department")).toEqual({ isActive: true, NOT: { id: "me" }, departmentId: "d1" });
    expect(peopleInScope(me, "site")).toEqual({ isActive: true, NOT: { id: "me" }, siteId: "s1" });
    expect(peopleInScope(me, "all")).toEqual({ isActive: true, NOT: { id: "me" } });
  });

  it("covers nobody when the scope needs a department or site the requester lacks", () => {
    const loose = { id: "me", departmentId: null, siteId: null };
    for (const s of ["requesters_department", "department", "requesters_site", "site"] as const) expect(peopleInScope(loose, s)).toBeNull();
    expect(peopleInScope(loose, "requesters_all")).not.toBeNull();
  });

  it("never offers technicians as editors", () => {
    expect(editorCandidatesWhere(me, "all")).toEqual({ AND: [{ isActive: true, NOT: { id: "me" } }, { userType: { not: "TECHNICIAN" } }] });
  });
});
