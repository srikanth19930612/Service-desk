import { describe, expect, it } from "vitest";
import { requestWhereFor } from "./scope";

const user = (scope: "ALL" | "SITE" | "GROUP" | "OWN" | null) => ({
  id: "u1",
  groupIds: ["g1"],
  siteIds: ["s1"],
  grants: scope ? [{ module: "requests", action: "view", scope }] : [],
});

describe("requestWhereFor", () => {
  it("denies access without a grant", () => {
    expect(requestWhereFor(user(null), "view")).toBeNull();
  });

  it("never includes deleted requests", () => {
    for (const s of ["ALL", "SITE", "GROUP", "OWN"] as const) {
      expect(requestWhereFor(user(s), "view")).toMatchObject({ isDeleted: false });
    }
  });

  it("limits GROUP scope to the user's groups, unrouted requests and their own requests", () => {
    expect(requestWhereFor(user("GROUP"), "view")).toEqual({
      isDeleted: false,
      OR: [
        { requesterId: "u1" },
        { createdById: "u1" },
        { technicianId: "u1" },
        { shares: { some: { userId: "u1" } } },
        { groupId: { in: ["g1"] } },
        { groupId: null, technicianId: null },
        // Phase 504: handed to a member of the group, in no group itself.
        { groupId: null, technician: { technicianGroups: { some: { groupId: { in: ["g1"] } } } } },
      ],
    });
  });

  it("never lets GROUP scope delete unrouted requests", () => {
    const deleter = { ...user("GROUP"), grants: [{ module: "requests", action: "delete", scope: "GROUP" as const }] };
    expect(requestWhereFor(deleter, "delete")?.OR).not.toContainEqual({ groupId: null, technicianId: null });
    expect(JSON.stringify(requestWhereFor(deleter, "delete"))).not.toContain("technicianGroups");
  });

  it("limits SITE scope to the user's sites", () => {
    expect(requestWhereFor(user("SITE"), "view")?.OR).toContainEqual({ siteId: { in: ["s1"] } });
  });

  it("limits OWN scope to raised, assigned or shared requests", () => {
    expect(requestWhereFor(user("OWN"), "view")).toEqual({
      isDeleted: false,
      OR: [{ requesterId: "u1" }, { createdById: "u1" }, { technicianId: "u1" }, { shares: { some: { userId: "u1" } } }],
    });
  });

  it("only lets sharing grant reading, never acting", () => {
    const editor = { ...user("OWN"), grants: [{ module: "requests", action: "edit", scope: "OWN" as const }] };
    expect(requestWhereFor(editor, "edit")?.OR).toEqual([{ requesterId: "u1" }, { createdById: "u1" }, { technicianId: "u1" }]);
  });

  it("checks the requested action, not just view", () => {
    expect(requestWhereFor(user("ALL"), "delete")).toBeNull();
  });
});
