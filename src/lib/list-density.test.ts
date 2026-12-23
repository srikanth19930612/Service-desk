// Phase 214: Table settings' Display density, as the reference has it (Compact or Comfort), kept
// per person and per list, Comfort when nothing was chosen.
import { describe, expect, it } from "vitest";
import { DENSITIES, densityFor, isDensityList, isListDensity, withDensity } from "@/lib/list-density";

describe("the choices", () => {
  it("are the reference's two", () => {
    expect(Object.values(DENSITIES)).toEqual(["Compact", "Comfort"]);
    expect(isListDensity("compact")).toBe(true);
    for (const bad of ["Compact", "dense", "", null, undefined, "toString"]) expect(isListDensity(bad)).toBe(false);
  });

  it("go on the lists with Table settings", () => {
    for (const list of ["changes", "requests", "projectTasks", "requesters", "technicians"]) expect(isDensityList(list)).toBe(true);
    for (const bad of ["contracts", "activities", "toString"]) expect(isDensityList(bad)).toBe(false);
  });
});

describe("each person's choice", () => {
  it("is Comfort until they choose, and Compact once they do", () => {
    expect(densityFor(null, "problems")).toBe("comfort");
    expect(densityFor({ problems: "compact" }, "problems")).toBe("compact");
    expect(densityFor({ problems: "compact" }, "changes")).toBe("comfort");
  });

  it("is kept per list: Comfort leaves the list out, and junk is dropped", () => {
    expect(withDensity(null, "changes", "compact")).toEqual({ changes: "compact" });
    expect(withDensity({ changes: "compact", problems: "compact" }, "changes", "comfort")).toEqual({ problems: "compact" });
    expect(withDensity({ contracts: "compact", toString: "compact", problems: "tight", releases: "compact" }, "requests", "compact")).toEqual({ releases: "compact", requests: "compact" });
    expect(withDensity([1, 2], "projects", "comfort")).toEqual({});
  });
});
