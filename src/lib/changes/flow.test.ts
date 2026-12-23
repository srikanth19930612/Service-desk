// Phase 404: what a change workflow can hold beyond its stages: its own statuses, entry statuses,
// conditions and steps.
import { describe, expect, it } from "vitest";
import { PLAN_SECTIONS } from "@/lib/plan-updates";
import { conditionFor, describeFlow, FLOW_FIELDS, flowOffers, flowProblem, flowUnreadable, missingFields, missingFieldsByPlace, offeredStatuses, parseFlow, stageHasSteps, stepFrom, type ChangeFlow } from "./flow";

const STAGES = ["submission", "planning", "cab", "implementation", "review", "close"];
const S = (id: string, stage: string, name: string, extra: { systemKey?: string; listedOnly?: boolean } = {}) => ({ id, stage, name, systemKey: extra.systemKey ?? null, listedOnly: extra.listedOnly ?? true });
const STATUSES = [
  S("req", "submission", "Requested", { systemKey: "submission.default", listedOnly: false }),
  S("plan", "planning", "Planning In Progress"),
  S("sub", "planning", "Submitted for Review"),
  S("plain", "planning", "Plan ready for review", { listedOnly: false }),
  S("wait", "cab", "Approval Pending"),
  S("yes", "cab", "Approved"),
  S("no", "cab", "Rejected"),
  S("work", "implementation", "In Progress"),
  S("done", "implementation", "Completed"),
  S("rev", "review", "In Progress"),
  S("ok", "close", "Completed", { systemKey: "close.completed", listedOnly: false }),
  S("gone", "close", "Cancelled", { systemKey: "close.cancelled", listedOnly: false }),
];
const flow = (over: Partial<ChangeFlow> = {}): ChangeFlow => ({
  statusIds: STATUSES.filter((s) => s.id !== "plain").map((s) => s.id),
  entry: { "planning.default": "plan", "cab.pending": "wait", "cab.approved": "yes", "cab.rejected": "no", "implementation.default": "work", "review.default": "rev" },
  conditions: [{ statusId: "sub", name: "Is it complete?", fields: ["backoutPlan", "lineManagerId"] }],
  steps: [
    { id: "a", kind: "move", from: "req", to: { stage: "planning", statusId: "plan" }, trigger: "auto" },
    { id: "b", kind: "approval", from: "sub", name: "Line Manager Approval", roles: ["lineManager"], rule: "ANYONE", approved: { stage: "cab", statusId: "wait" }, rejected: { stage: "close", statusId: "gone" } },
    { id: "c", kind: "move", from: "yes", to: { stage: "implementation", statusId: "work" }, trigger: "auto" },
    { id: "d", kind: "move", from: "done", to: { stage: "review", statusId: "rev" }, trigger: "manual" },
  ],
  ...over,
});
const problem = (over: Partial<ChangeFlow>) => flowProblem(flow(over), STAGES, STATUSES, ["lineManager", "owner"]);

describe("a change workflow's flow", () => {
  it("reads a stored flow, and tells one that cannot be read from none at all", () => {
    expect(parseFlow(null)).toBeNull();
    expect(flowUnreadable(null)).toBe(false);
    expect(parseFlow(flow())).toEqual(flow());
    // Lists left out are empty.
    expect(parseFlow({})).toEqual({ statusIds: [], entry: {}, conditions: [], steps: [] });
    expect(parseFlow({ steps: [{ id: "x", kind: "jump" }] })).toBeNull();
    expect(flowUnreadable({ steps: [{ id: "x", kind: "jump" }] })).toBe(true);
    expect(parseFlow({ steps: [{ id: "x", kind: "move", from: "a", to: { stage: "dance", statusId: "b" }, trigger: "auto" }] })).toBeNull();
  });

  it("offers a workflow its listed statuses, and everyone else the ones not kept for listing", () => {
    const f = flow();
    expect(flowOffers(f, STATUSES[1])).toBe(true);
    expect(flowOffers(f, STATUSES[3])).toBe(false);
    expect(flowOffers(null, STATUSES[1])).toBe(false);
    expect(flowOffers(null, STATUSES[3])).toBe(true);
    // A flow that lists nothing takes the plain statuses.
    expect(flowOffers(flow({ statusIds: [] }), STATUSES[3])).toBe(true);
    expect(offeredStatuses(f, STATUSES, "planning").map((s) => s.id)).toEqual(["plan", "sub"]);
    expect(offeredStatuses(null, STATUSES, "planning").map((s) => s.id)).toEqual(["plain"]);
  });

  it("finds a status's step and condition, and the stages left by their statuses", () => {
    const f = flow();
    expect(stepFrom(f, "sub")?.id).toBe("b");
    expect(stepFrom(f, "plan")).toBeNull();
    expect(stepFrom(null, "sub")).toBeNull();
    expect(conditionFor(f, "sub")?.name).toBe("Is it complete?");
    expect(stageHasSteps(f, STATUSES, "implementation")).toBe(true);
    expect(stageHasSteps(f, STATUSES, "review")).toBe(false);
    expect(stageHasSteps(null, STATUSES, "implementation")).toBe(false);
  });

  it("names the fields a condition still asks for", () => {
    expect(missingFields({ backoutPlan: "  ", lineManagerId: "u1" }, ["backoutPlan", "lineManagerId"])).toEqual(["Backout plan"]);
    expect(missingFields({ backoutPlan: "Roll back", lineManagerId: null }, ["backoutPlan", "lineManagerId"])).toEqual(["Line manager"]);
    expect(missingFields({ backoutPlan: "Roll back", lineManagerId: "u1" }, ["backoutPlan", "lineManagerId"])).toEqual([]);
    // A field that is not one a condition can ask for is not asked for.
    expect(missingFields({}, ["title"])).toEqual([]);
  });

  it("says where each missing field is filled in: Edit, or the Planning tab for the plan", () => {
    const asked = ["description", "rolloutPlan", "backoutPlan", "scheduledStart", "cabId", "lineManagerId"];
    expect(missingFieldsByPlace({}, asked)).toBe("Description, Scheduled start, CAB, Line manager (Edit) and Rollout plan, Backout plan (Planning tab)");
    expect(missingFieldsByPlace({ rolloutPlan: "Swap at night", backoutPlan: "Put it back" }, asked)).toBe("Description, Scheduled start, CAB, Line manager (Edit)");
    expect(missingFieldsByPlace({ description: "Core switch", scheduledStart: new Date(0), cabId: "c1", lineManagerId: "u1", rolloutPlan: " " }, asked)).toBe("Rollout plan, Backout plan (Planning tab)");
    expect(missingFieldsByPlace({ description: "Core switch", scheduledStart: new Date(0), cabId: "c1", lineManagerId: "u1", rolloutPlan: "Swap", backoutPlan: "Back" }, asked)).toBeNull();
    expect(missingFieldsByPlace({}, ["title"])).toBeNull();
    // The Planning tab's own sections, and no others, are the ones said to be there.
    expect(FLOW_FIELDS.filter((f) => f.plan).map((f) => f.key)).toEqual(PLAN_SECTIONS.map((s) => s.key));
  });

  it("writes the conditions and steps out in the workflow's order", () => {
    const lines = describeFlow(flow(), STAGES, STATUSES, { lineManager: "Line manager" });
    expect(lines.map((l) => `${l.when} > ${l.then}`)).toEqual([
      "Submission: Requested > Moves by itself to Planning: Planning In Progress.",
      "Before Planning: Submitted for Review > Is it complete? Needs: Backout plan, Line manager.",
      "Planning: Submitted for Review > Line Manager Approval: asks Line manager. Approved: CAB evaluation: Approval Pending. Rejected: Close: Cancelled.",
      "CAB evaluation: Approved > Moves by itself to Implementation: In Progress.",
      "Implementation: Completed > Waits for someone to move it to Review: In Progress.",
    ]);
  });

  it("accepts the flow as drawn", () => {
    expect(problem({})).toBeNull();
  });

  it("refuses statuses, entries and steps that do not fit the workflow", () => {
    expect(flowProblem(flow(), ["submission", "planning", "cab", "implementation", "close"], STATUSES, ["lineManager"])).toMatch(/stage the workflow does not have/);
    expect(problem({ statusIds: ["req", "nope"] })).toMatch(/no longer exists/);
    expect(problem({ entry: { "close.completed": "ok" } })).toMatch(/not a point where this workflow sets a status/);
    expect(problem({ entry: { "planning.default": "work" } })).toMatch(/not a status the workflow offers in that stage/);
    const step = (s: ChangeFlow["steps"][number]) => problem({ steps: [s] });
    expect(step({ id: "x", kind: "move", from: "plain", to: { stage: "planning", statusId: "sub" }, trigger: "auto" })).toMatch(/starts from a status the workflow does not offer/);
    expect(step({ id: "x", kind: "move", from: "ok", to: { stage: "close", statusId: "gone" }, trigger: "auto" })).toMatch(/cannot start from a Close status/);
    expect(step({ id: "x", kind: "move", from: "wait", to: { stage: "implementation", statusId: "work" }, trigger: "auto" })).toMatch(/its vote decides/);
    expect(step({ id: "x", kind: "move", from: "plan", to: { stage: "implementation", statusId: "sub" }, trigger: "auto" })).toMatch(/does not offer in that stage/);
    expect(step({ id: "x", kind: "move", from: "plan", to: { stage: "planning", statusId: "plan" }, trigger: "auto" })).toMatch(/its own status/);
    expect(step({ id: "x", kind: "move", from: "work", to: { stage: "planning", statusId: "plan" }, trigger: "auto" })).toMatch(/back to an earlier stage/);
    expect(step({ id: "x", kind: "move", from: "plan", to: { stage: "cab", statusId: "yes" }, trigger: "auto" })).toMatch(/lead to the status that waits for the CAB/);
    expect(step({ id: "x", kind: "move", from: "no", to: { stage: "cab", statusId: "wait" }, trigger: "auto" })).toMatch(/must come from an earlier stage/);
    expect(step({ id: "x", kind: "approval", from: "yes", name: "Second look", roles: ["owner"], rule: "ANYONE", approved: { stage: "implementation", statusId: "work" }, rejected: { stage: "close", statusId: "gone" } })).toMatch(/cannot start in CAB evaluation/);
    expect(step({ id: "x", kind: "approval", from: "sub", name: "Sponsor", roles: ["sponsor"], rule: "ANYONE", approved: { stage: "cab", statusId: "wait" }, rejected: { stage: "close", statusId: "gone" } })).toMatch(/role that does not exist/);
    expect(problem({ steps: [...flow().steps, { id: "e", kind: "move", from: "req", to: { stage: "planning", statusId: "sub" }, trigger: "manual" }] })).toMatch(/only one step/);
    expect(problem({ conditions: [{ statusId: "sub", name: "Ready?", fields: ["title"] }] })).toMatch(/status or field that does not exist/);
  });
});
