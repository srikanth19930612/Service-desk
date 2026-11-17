// Phase 201: a release's Impact details and Checklist, as the reference's Planning has them: the
// sections in its order, release templates, the stage's closure-rule fields and Copy release.
import { describe, expect, it } from "vitest";
import { RELEASE_STAGE_FIELDS } from "@/lib/closure-rules";
import { PLAN_SECTIONS } from "@/lib/plan-updates";
import { readCopyParts, RELEASE_COPY_KEYS } from "@/lib/releases/copy-parts";
import { RELEASE_TEMPLATE_FIELDS, releaseTemplateDefaults } from "@/lib/releases/templates";

describe("the Planning sections", () => {
  it("are the reference's four, in its order", () => {
    expect(PLAN_SECTIONS.map((s) => s.label)).toEqual(["Impact details", "Rollout plan", "Backout plan", "Checklist"]);
  });
});

describe("a release template", () => {
  it("can hold Impact details and a Checklist", () => {
    expect(RELEASE_TEMPLATE_FIELDS).toEqual(expect.arrayContaining(["impactDetails", "checklist"]));
    expect(releaseTemplateDefaults({ impactDetails: "Mail is down for an hour.", checklist: " ", rolloutPlan: "Wave 1" })).toEqual({ impactDetails: "Mail is down for an hour.", rolloutPlan: "Wave 1" });
  });
});

describe("the Planning stage's closure-rule fields", () => {
  it("offer Impact details and Checklist with the plans, in the reference's order", () => {
    expect(RELEASE_STAGE_FIELDS.planning.map((f) => f.label)).toEqual(["Impact details", "Rollout plan", "Backout plan", "Checklist", "Stage notes"]);
  });
});

describe("Copy release", () => {
  it("offers Impact details and Checklist as parts of their own", () => {
    expect(RELEASE_COPY_KEYS).toEqual(expect.arrayContaining(["impact", "checklist"]));
    expect([...readCopyParts("impact,checklist,rollout")]).toEqual(["impact", "checklist", "rollout"]);
  });
});
