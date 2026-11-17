// Phase 199: Copy release's choices, as the reference groups them, and reading them back.
import { describe, expect, it } from "vitest";
import { copyStages, readCopyParts, RELEASE_COPY_GROUPS, RELEASE_COPY_KEYS } from "@/lib/releases/copy-parts";

describe("the choices", () => {
  it("are grouped by stage in the release's order, as the reference groups them", () => {
    expect(RELEASE_COPY_GROUPS.map((g) => g.label)).toEqual(["Submission", "Planning", "Development", "Testing", "UAT", "Deployment", "Training", "Review", "Closure"]);
    expect(RELEASE_COPY_GROUPS[0].items.map((i) => i.label)).toEqual(["Release roles", "Attachments", "Stage notes", "Tasks"]);
    // Phase 201: Impact details and Checklist, in the reference's order; Phase 203: the sections' files.
    expect(RELEASE_COPY_GROUPS[1].items.map((i) => i.label)).toEqual(["Impact details", "Roll out plan", "Back out plan", "Checklist", "Attachments", "Downtime", "Stage notes", "Tasks"]);
    // Phase 202: Development to Review also offer their own scheduled dates, unticked to start with;
    // Phase 203: every later stage its boxes' files.
    for (const g of RELEASE_COPY_GROUPS.slice(2)) {
      const own = g.stage === "closure" ? [] : [`schedule:${g.stage}`];
      expect(g.items.map((i) => i.key)).toEqual([`notes:${g.stage}`, `files:${g.stage}`, `tasks:${g.stage}`, ...own]);
    }
    expect(RELEASE_COPY_GROUPS.flatMap((g) => g.items).filter((i) => i.off).map((i) => i.key)).toEqual(["schedule:development", "schedule:testing", "schedule:uat", "schedule:deployment", "schedule:training", "schedule:review"]);
  });

  it("each have their own key", () => {
    expect(new Set(RELEASE_COPY_KEYS).size).toBe(RELEASE_COPY_KEYS.length);
    expect(RELEASE_COPY_KEYS).toContain("tasks:closure");
  });
});

describe("the parts asked for", () => {
  it("are read from the address's repeated values or the form's list, known ones only", () => {
    expect([...readCopyParts(["roles", "tasks:planning", "junk", "notes:review"])]).toEqual(["roles", "tasks:planning", "notes:review"]);
    expect([...readCopyParts("attachments, downtime,rollout,,tasks:mars")]).toEqual(["attachments", "downtime", "rollout"]);
    expect(readCopyParts(undefined).size).toBe(0);
    expect(readCopyParts(42).size).toBe(0);
  });

  it("name the stages whose notes and tasks come along, in the release's order", () => {
    const parts = readCopyParts(["tasks:review", "tasks:submission", "notes:testing", "notes:junk"]);
    expect(copyStages(parts, "tasks")).toEqual(["submission", "review"]);
    expect(copyStages(parts, "notes")).toEqual(["testing"]);
  });
});
