import { describe, expect, it } from "vitest";
import { parseTemplateDefaults, readTemplateTasks, tasksAsText, templateWorkflowAllowed, templateWorkflowError } from "./templates";

const NORMAL = ["submission", "planning", "cab", "implementation", "review", "close"];
const STANDARD = ["submission", "implementation", "close"];

describe("templateWorkflowError", () => {
  it("ties skipping CAB to pre-approval", () => {
    expect(templateWorkflowError(true, STANDARD)).toBeNull();
    expect(templateWorkflowError(false, NORMAL)).toBeNull();
    expect(templateWorkflowError(false, null)).toBeNull();
    expect(templateWorkflowError(true, NORMAL)).toMatch(/without CAB/);
    expect(templateWorkflowError(true, null)).toMatch(/needs a workflow/);
    expect(templateWorkflowError(false, STANDARD)).toMatch(/only a pre-approved/);
  });

  it("re-checks at use, so a workflow edited later cannot open a gap", () => {
    expect(templateWorkflowAllowed({ preApproved: false, workflow: { isActive: true, stages: STANDARD } })).toBe(false);
    expect(templateWorkflowAllowed({ preApproved: true, workflow: { isActive: false, stages: STANDARD } })).toBe(false);
    expect(templateWorkflowAllowed({ preApproved: true, workflow: { isActive: true, stages: STANDARD } })).toBe(true);
    expect(templateWorkflowAllowed({ preApproved: false, workflow: null })).toBe(false);
  });
});

describe("template tasks and defaults", () => {
  it("reads one task per line with an optional stage, checked against the workflow", () => {
    const { tasks } = readTemplateTasks("Implementation: Restart the print spooler\nreview: Confirm printing works\nCall the user: 5 minutes", STANDARD.concat("review"));
    expect(tasks).toEqual([
      { stage: "implementation", title: "Restart the print spooler" },
      { stage: "review", title: "Confirm printing works" },
      { stage: null, title: "Call the user: 5 minutes" },
    ]);
    expect(readTemplateTasks("UAT: Test it", STANDARD).error).toMatch(/no UAT stage/);
    expect(tasksAsText(tasks)).toBe("Implementation: Restart the print spooler\nReview: Confirm printing works\nCall the user: 5 minutes");
  });

  it("keeps only known default fields", () => {
    expect(parseTemplateDefaults({ title: "Printer restart", priorityId: "p1", ownerId: "u1", stage: "close", rolloutPlan: " " })).toEqual({ title: "Printer restart", priorityId: "p1" });
    expect(parseTemplateDefaults("nonsense")).toEqual({});
  });
});
