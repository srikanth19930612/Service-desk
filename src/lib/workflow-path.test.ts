import { describe, expect, it } from "vitest";
import { executedPath, statusKey } from "./workflow-path";

const stages = [
  { key: "submission", label: "Submission" },
  { key: "planning", label: "Planning" },
  { key: "testing", label: "Testing" },
];
const defaults = { submission: "Requested", planning: "In progress", testing: "In progress" };

describe("executed path", () => {
  it("starts in the first stage on its default status", () => {
    const p = executedPath({ stages, defaults, events: [], current: { stage: "submission", status: "Requested" } });
    expect([...p.stages]).toEqual(["submission"]);
    expect(p.statuses.has(statusKey("submission", "Requested"))).toBe(true);
  });

  it("follows status changes, stage moves and send-backs", () => {
    const p = executedPath({
      stages,
      defaults,
      events: [
        { action: "release.status", changes: [{ field: "statusId", to: "Accepted" }] },
        { action: "release.stage", changes: [{ field: "stage", to: "Planning" }] },
        { action: "release.status", changes: [{ field: "statusId", to: "Approved" }] },
        { action: "release.sent_back", changes: [{ field: "stage", to: "Submission" }] },
        // Other history is ignored.
        { action: "release.updated", changes: [{ field: "title", to: "x" }] },
      ],
      current: { stage: "submission", status: "Requested" },
    });
    expect([...p.stages].sort()).toEqual(["planning", "submission"]);
    expect([...p.statuses].sort()).toEqual([statusKey("planning", "Approved"), statusKey("planning", "In progress"), statusKey("submission", "Accepted"), statusKey("submission", "Requested")].sort());
    expect(p.stages.has("testing")).toBe(false);
  });

  it("takes a stage move that names its status to that status, not the stage's default (Phase 404)", () => {
    const p = executedPath({
      stages,
      defaults,
      events: [
        { action: "change.stage", changes: [{ field: "stage", to: "Planning" }, { field: "statusId", to: "Failed" }] },
        { action: "change.sent_back", changes: [{ field: "stage", to: "Submission" }] },
      ],
      current: { stage: "submission", status: "Requested" },
    });
    expect(p.statuses.has(statusKey("planning", "Failed"))).toBe(true);
    expect(p.statuses.has(statusKey("planning", "In progress"))).toBe(false);
  });

  it("always counts where the record is now", () => {
    const p = executedPath({ stages, defaults: {}, events: [], current: { stage: "testing", status: "Failed" } });
    expect(p.stages.has("testing")).toBe(true);
    expect(p.statuses.has(statusKey("testing", "Failed"))).toBe(true);
  });
});
