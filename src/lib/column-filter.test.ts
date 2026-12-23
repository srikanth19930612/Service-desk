import { describe, expect, it } from "vitest";
import { CHANGE_STAGES } from "@/lib/changes/stages";
import { PROBLEM_STATUSES } from "@/lib/problems/labels";
import { columnFilterOf } from "./column-filter";

describe("a board column in a list address (Phase 409)", () => {
  it("takes one of the board's own columns and nothing else", () => {
    expect(columnFilterOf(["a", "b"] as const, "b")).toBe("b");
    expect(columnFilterOf(["a", "b"] as const, "c")).toBeNull();
    expect(columnFilterOf(["a", "b"] as const, "")).toBeNull();
    expect(columnFilterOf(["a", "b"] as const, ["a"])).toBeNull();
    expect(columnFilterOf(["a", "b"] as const, undefined)).toBeNull();
    // Not a property of the list itself.
    expect(columnFilterOf(["a", "b"] as const, "length")).toBeNull();
  });

  it("reads every problem status and every change stage", () => {
    for (const s of PROBLEM_STATUSES) expect(columnFilterOf(PROBLEM_STATUSES, s)).toBe(s);
    expect(columnFilterOf(PROBLEM_STATUSES, "open")).toBeNull();
    const stages = CHANGE_STAGES.map((s) => s.key);
    for (const s of stages) expect(columnFilterOf(stages, s)).toBe(s);
    expect(columnFilterOf(stages, "Planning")).toBeNull();
  });
});
