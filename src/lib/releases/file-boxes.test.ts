// Phase 203: a release's stage and Planning file boxes, as the reference has them, and which files a copy takes.
import { describe, expect, it } from "vitest";
import { readCopyParts } from "@/lib/releases/copy-parts";
import { boxesOf, boxName, copyFileSelection, FILE_STAGES, fileBox, RELEASE_FILE_BOXES } from "@/lib/releases/file-boxes";

describe("the boxes", () => {
  it("are the reference's, stage by stage", () => {
    const by = (stage: string) => boxesOf(stage).map((b) => b.label);
    expect(by("submission")).toEqual([]);
    expect(by("planning")).toEqual(["Impact details", "Rollout plan", "Backout plan", "Checklist"]);
    expect(by("development")).toEqual(["Attachments"]);
    expect(by("testing")).toEqual(["Test cases", "Issues found"]);
    expect(by("uat")).toEqual(["Test plans", "Issues found"]);
    expect(by("deployment")).toEqual(["Issues found"]);
    for (const s of ["training", "review", "closure"]) expect(by(s)).toEqual(["Attachments"]);
    expect(FILE_STAGES).toEqual(["planning", "development", "testing", "uat", "deployment", "training", "review", "closure"]);
  });

  it("each have their own slot and a name of their own", () => {
    expect(new Set(RELEASE_FILE_BOXES.map((b) => b.slot)).size).toBe(RELEASE_FILE_BOXES.length);
    expect(fileBox("testing.testCases")).toMatchObject({ stage: "testing", label: "Test cases" });
    expect([fileBox("testing.junk"), fileBox(null), fileBox("submission.attachments")]).toEqual([null, null, null]);
    expect(boxName(fileBox("testing.testCases")!)).toBe("Testing: Test cases");
    expect(boxName(fileBox("development.attachments")!)).toBe("Development: Attachments");
    expect(RELEASE_FILE_BOXES.map(boxName).filter((n) => n === "Attachments")).toEqual([]);
  });
});

describe("the files a copy takes", () => {
  it("are the release's own with Attachments, and the boxes of the stages whose Attachments are ticked", () => {
    expect(copyFileSelection(readCopyParts(["attachments", "files:testing", "files:planning"]))).toEqual({
      own: true,
      slots: ["planning.impactDetails", "planning.rolloutPlan", "planning.backoutPlan", "planning.checklist", "testing.testCases", "testing.issuesFound"],
    });
    expect(copyFileSelection(readCopyParts(["files:closure"]))).toEqual({ own: false, slots: ["closure.attachments"] });
    expect(copyFileSelection(readCopyParts(["tasks:testing"]))).toEqual({ own: false, slots: [] });
  });
});
