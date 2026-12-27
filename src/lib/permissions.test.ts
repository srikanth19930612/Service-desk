import { describe, expect, it } from "vitest";
import { opensSetup, scopeFor, SYSTEM_ROLES, ALL_PERMISSIONS } from "./permissions";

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

  it("gives Setup at the scope All only (Phase 502)", () => {
    for (const scope of ["OWN", "GROUP", "SITE"] as const) expect(scopeFor([{ module: "admin.users", action: "manage", scope }], "admin.users", "manage")).toBeNull();
    expect(scopeFor([{ module: "admin.users", action: "manage", scope: "SITE" }, { module: "admin.users", action: "manage", scope: "ALL" }], "admin.users", "manage")).toBe("ALL");
  });
});

describe("system roles", () => {
  it("gives the administrator every permission at ALL scope", () => {
    const admin = SYSTEM_ROLES.find((r) => r.name === "Administrator")!;
    expect(admin.grants).toHaveLength(ALL_PERMISSIONS.length);
    expect(admin.grants.every((g) => g.scope === "ALL")).toBe(true);
  });

  it("keeps everyone but the administrator out of Setup", () => {
    for (const r of SYSTEM_ROLES.filter((r) => r.name !== "Administrator")) expect(r.grants.filter((g) => g.module.startsWith("admin."))).toEqual([]);
  });

  it("opens Setup with a Setup right at the scope All only", () => {
    const at = (scope: "ALL" | "SITE" | "OWN", module = "admin.users") => opensSetup([{ module: "requests", scope: "ALL" }, { module, scope }]);
    expect([at("ALL"), at("SITE"), at("OWN"), at("ALL", "reports")]).toEqual([true, false, false, false]);
  });

  it("keeps requesters out of admin areas", () => {
    const requester = SYSTEM_ROLES.find((r) => r.name === "Requester")!;
    expect(requester.grants.some((g) => g.module.startsWith("admin."))).toBe(false);
  });
});
