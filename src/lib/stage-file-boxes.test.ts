// Phase 204: a change's stage and Planning file boxes beside a release's (Phase 203), as the reference has them.
import { describe, expect, it } from "vitest";
import { boxName, FILE_BOXES, isBoxKind, stageBoxes, stageFileBox } from "@/lib/stage-file-boxes";

describe("a change's boxes", () => {
  it("are the reference's, stage by stage", () => {
    const by = (stage: string) => stageBoxes("change", stage).map((b) => b.label);
    expect(by("submission")).toEqual([]);
    expect(by("planning")).toEqual(["Impact details", "Rollout plan", "Backout plan", "Checklist"]);
    expect(by("cab")).toEqual([]);
    expect(by("implementation")).toEqual(["Attachments"]);
    expect(by("uat")).toEqual(["Test plans", "Issues"]);
    expect(by("release")).toEqual(["Issues"]);
    expect(by("review")).toEqual(["Attachments"]);
    expect(by("close")).toEqual(["Attachments"]);
  });

  it("are named for the change's stages and kept apart from a release's", () => {
    expect(boxName(stageFileBox("change", "uat.testPlans")!)).toBe("UAT: Test plans");
    expect(boxName(stageFileBox("change", "release.issues")!)).toBe("Release: Issues");
    expect(boxName(stageFileBox("change", "implementation.attachments")!)).toBe("Implementation: Attachments");
    expect(stageFileBox("change", "testing.testCases")).toBeNull();
    expect(stageFileBox("release", "release.issues")).toBeNull();
    expect(stageFileBox("change", "planning.checklist")?.kind).toBe("change");
    for (const kind of ["release", "change"] as const) expect(new Set(FILE_BOXES[kind].map((b) => b.slot)).size).toBe(FILE_BOXES[kind].length);
    expect([isBoxKind("change"), isBoxKind("release"), isBoxKind("problem")]).toEqual([true, true, false]);
  });
});
