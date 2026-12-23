import { describe, expect, it } from "vitest";
import type { Grant } from "@/lib/permissions";
import { canSearchModule, chosenSearchModule, moduleTakesFilters, SEARCH_MODULES, searchModuleLabel, searchModuleOf, searchModulesFor } from "./search-modules";

const grant = (module: string, action = "view", scope: Grant["scope"] = "ALL"): Grant => ({ module, action, scope });
const keys = (grants: Grant[]) => searchModulesFor(grants).map((m) => m.key);

describe("search modules (Phase 405)", () => {
  it("offers nothing to a person without any view permission", () => {
    expect(searchModulesFor([])).toEqual([]);
    for (const m of SEARCH_MODULES) expect(canSearchModule([], m.key), m.key).toBe(false);
  });

  it("offers requests and archived requests on the requests permission, at any scope", () => {
    expect(keys([grant("requests", "view", "OWN")])).toEqual(["requests", "archived"]);
    expect(keys([grant("requests", "view", "ALL")])).toEqual(["requests", "archived"]);
  });

  it("does not take another action on the module for the view permission", () => {
    expect(keys([grant("requests", "create"), grant("problems", "edit"), grant("assets", "delete")])).toEqual([]);
  });

  it("offers consumables, software and configuration items with assets, as their pages do", () => {
    expect(keys([grant("assets")])).toEqual(["assets", "consumables", "software", "cmdb"]);
  });

  it("offers each other module on its own permission only", () => {
    for (const [module, key] of [
      ["problems", "problems"],
      ["changes", "changes"],
      ["releases", "releases"],
      ["solutions", "solutions"],
      ["contracts", "contracts"],
      ["purchases", "purchases"],
      ["maintenance", "maintenance"],
      ["projects", "projects"],
    ] as const) {
      expect(keys([grant(module)]), module).toEqual([key]);
    }
  });

  it("offers people to user managers only", () => {
    expect(keys([grant("admin.users", "manage")])).toEqual(["people"]);
    expect(keys([grant("admin.users", "view")])).toEqual([]);
    expect(keys([grant("admin.assets", "manage")])).toEqual([]);
    expect(canSearchModule([grant("requests"), grant("assets")], "people")).toBe(false);
  });

  it("lists the picker in the reference's order, with ours it lacks last", () => {
    const all = SEARCH_MODULES.map((m) => grant(m.module, m.action));
    expect(keys(all)).toEqual(["requests", "archived", "problems", "changes", "releases", "assets", "consumables", "software", "purchases", "contracts", "solutions", "cmdb", "maintenance", "projects", "people"]);
    // Every module is in the picker exactly once.
    expect([...keys(all)].sort()).toEqual(SEARCH_MODULES.map((m) => m.key).sort());
  });

  it("keeps the names the results are headed with", () => {
    expect(searchModuleLabel("requests")).toBe("Requests");
    expect(searchModuleLabel("archived")).toBe("Archived requests");
    expect(searchModuleLabel("cmdb")).toBe("Configuration items");
    expect(searchModuleLabel("purchases")).toBe("Purchase orders");
  });

  it("reads a module from an address, and nothing from anything else", () => {
    expect(searchModuleOf("changes")).toBe("changes");
    expect(searchModuleOf("Changes")).toBe("");
    expect(searchModuleOf("")).toBe("");
    expect(searchModuleOf("toString")).toBe("");
    expect(searchModuleOf("__proto__")).toBe("");
    expect(searchModuleOf(["changes"])).toBe("");
    expect(searchModuleOf(undefined)).toBe("");
  });

  it("falls back to every module for a module the person may not search, or an unknown one", () => {
    const grants = [grant("requests"), grant("changes")];
    expect(chosenSearchModule(grants, "changes")).toBe("changes");
    expect(chosenSearchModule(grants, "archived")).toBe("archived");
    expect(chosenSearchModule(grants, "people")).toBe("");
    expect(chosenSearchModule(grants, "contracts")).toBe("");
    expect(chosenSearchModule(grants, "nothing")).toBe("");
    expect(chosenSearchModule(grants, undefined)).toBe("");
  });

  it("says which modules the field filters narrow", () => {
    expect(SEARCH_MODULES.filter((m) => moduleTakesFilters(m.key)).map((m) => m.key)).toEqual(["requests", "archived"]);
  });
});
