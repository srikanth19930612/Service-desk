// Phase 313: a release downtime says how many associated changes its form does not list.
import { describe, expect, it } from "vitest";
import { unseenLinks } from "@/lib/involved-unseen";
import { associatedChangesLine, keptChangesNote } from "./downtime-unseen";

describe("the edit form's note", () => {
  it("is absent when every associated change is listed", () => {
    expect(keptChangesNote(0)).toBeNull();
  });

  it("names one, and several, kept when saved", () => {
    expect(keptChangesNote(1)).toBe("1 more associated change is not listed here (outside your access, in the trash or no longer this release's) and stays associated when you save.");
    expect(keptChangesNote(3)).toBe("3 more associated changes are not listed here (outside your access, in the trash or no longer this release's) and stay associated when you save.");
  });

  it("counts the associations the listed changes do not hold, as the save keeps them", () => {
    // Listed: the release's changes the person sees, not in the trash. "hidden", "trashed" and "unlinked" are not.
    const listed = [{ value: "mine" }, { value: "spare" }];
    expect(unseenLinks(["mine", "hidden", "trashed", "unlinked"], listed)).toBe(3);
    expect(unseenLinks(["mine"], listed)).toBe(0);
  });
});

describe("the row's Changes line", () => {
  it("names the listed changes and counts the others", () => {
    expect(associatedChangesLine(["CH-3", "CH-5"], 0)).toBe("Changes: CH-3, CH-5");
    expect(associatedChangesLine(["CH-3"], 2)).toBe("Changes: CH-3, 2 more not listed");
    expect(associatedChangesLine([], 1)).toBe("Changes: 1 not listed");
  });

  it("is absent with no associated change", () => {
    expect(associatedChangesLine([], 0)).toBeNull();
  });
});
