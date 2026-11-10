import { describe, expect, it } from "vitest";
import { scopeFor, SYSTEM_ROLES, ALL_PERMISSIONS } from "./permissions";

describe("scopeFor", () => {
  it("returns null when the action is not granted", () => {
    expect(scopeFor([{ module: "requests", action: "view", scope: "OWN" }], "requests", "edit")).toBeNull();
  });

  it("returns the widest scope across roles", () => {
    const grants = [
      { module: "requests", action: "view", scope: "OWN" as const },
      { module: "requests", action: "view", scope: "SITE" as const },
      { module: "requests", action: "view", scope: "GROUP" as const },
    ];
    expect(scopeFor(grants, "requests", "view")).toBe("SITE");
  });
});

describe("system roles", () => {
  it("gives the administrator every permission at ALL scope", () => {
    const admin = SYSTEM_ROLES.find((r) => r.name === "Administrator")!;
    expect(admin.grants).toHaveLength(ALL_PERMISSIONS.length);
    expect(admin.grants.every((g) => g.scope === "ALL")).toBe(true);
  });

  it("keeps requesters out of admin areas", () => {
    const requester = SYSTEM_ROLES.find((r) => r.name === "Requester")!;
    expect(requester.grants.some((g) => g.module.startsWith("admin."))).toBe(false);
  });
});
