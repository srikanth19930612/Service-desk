import { describe, expect, it } from "vitest";
import { earlierStages, nextStage, validateWorkflowStages } from "./stages";

describe("change workflow stages", () => {
  it("accepts a standard workflow without CAB and rejects broken ones", () => {
    expect(validateWorkflowStages(["submission", "implementation", "close"])).toBeNull();
    expect(validateWorkflowStages(["planning", "close"])).toMatch(/start with submission/);
    expect(validateWorkflowStages(["submission", "review"])).toMatch(/end with close/);
    expect(validateWorkflowStages(["submission", "cab", "cab", "close"])).toMatch(/only once/);
    expect(validateWorkflowStages(["submission", "review", "cab", "close"])).toMatch(/usual order/);
    expect(validateWorkflowStages(["submission", "dance", "close"])).toMatch(/Unknown stage/);
  });

  it("walks forward and lists earlier stages", () => {
    const flow = ["submission", "planning", "cab", "implementation", "close"];
    expect(nextStage(flow, "planning")).toBe("cab");
    expect(nextStage(flow, "close")).toBeNull();
    expect(earlierStages(flow, "implementation")).toEqual(["submission", "planning", "cab"]);
    expect(earlierStages(flow, "submission")).toEqual([]);
  });
});
