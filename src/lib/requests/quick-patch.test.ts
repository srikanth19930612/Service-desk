// The request page's quick changes turned into a patch; Phase 272: the panel and Assign send only
// the properties changed on the page.
import { describe, expect, it } from "vitest";
import { quickPatch } from "./quick-patch";

const panel = { statusId: "s-open", priorityId: "", groupId: "g-1", technicianId: "", reason: "" };

describe("quickPatch", () => {
  it("sends every property posted when the form does not name its changes", () => {
    expect(quickPatch(panel)).toEqual({ statusId: "s-open", priorityId: null, groupId: "g-1", technicianId: null });
  });

  it("sends only Close's own fields, leaving empty closure fields alone", () => {
    expect(quickPatch({ statusId: "s-closed", closureCodeId: "", closureComments: "Fixed", resolution: "" })).toEqual({ statusId: "s-closed", closureComments: "Fixed" });
    expect(quickPatch({ statusId: "" })).toEqual({});
  });

  it("keeps only the properties the form says were changed", () => {
    expect(quickPatch({ ...panel, changedOnly: "1", changed: "priorityId", priorityId: "p-high" })).toEqual({ priorityId: "p-high" });
    expect(quickPatch({ ...panel, changedOnly: "1", changed: ["statusId", "groupId"], statusId: "s-progress", groupId: "" })).toEqual({ statusId: "s-progress", groupId: null });
  });

  it("clears a property changed to none, and sends nothing when nothing was changed", () => {
    expect(quickPatch({ ...panel, technicianId: "", changedOnly: "1", changed: "technicianId" })).toEqual({ technicianId: null });
    expect(quickPatch({ ...panel, changedOnly: "1" })).toEqual({});
    // Other names (the comments box) change no property.
    expect(quickPatch({ ...panel, changedOnly: "1", changed: "reason" })).toEqual({});
  });
});
