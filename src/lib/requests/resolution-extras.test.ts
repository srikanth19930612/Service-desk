// Phase 248: the worklog logged with a resolution ("Add Worklog").
import { describe, expect, it } from "vitest";
import { readResolutionWorklog } from "./resolution-extras";

const input = (over: Partial<Parameters<typeof readResolutionWorklog>[0]> = {}) => ({ add: true, hours: "1", minutes: "30", typeId: "", description: "", ...over });

describe("the worklog with a resolution", () => {
  it("is none unless Add worklog is ticked, whatever the boxes hold", () => {
    expect(readResolutionWorklog(input({ add: false, hours: "x" }))).toEqual({ worklog: null });
  });

  it("reads the time taken, its type and description", () => {
    expect(readResolutionWorklog(input({ typeId: " t1 ", description: "  Swapped the cable  " }))).toEqual({ worklog: { minutes: 90, worklogTypeId: "t1", description: "Swapped the cable" } });
    expect(readResolutionWorklog(input({ hours: "", minutes: "20" }))).toEqual({ worklog: { minutes: 20, worklogTypeId: null, description: null } });
  });

  it("refuses a missing, unreadable, empty or over-long time", () => {
    expect(readResolutionWorklog(input({ hours: "", minutes: "" }))).toEqual({ error: "Enter the time taken." });
    expect(readResolutionWorklog(input({ hours: "a" }))).toEqual({ error: "Enter the time taken in hours and minutes." });
    expect(readResolutionWorklog(input({ hours: "0", minutes: "0" }))).toEqual({ error: "Enter at least one minute." });
    expect(readResolutionWorklog(input({ hours: "200", minutes: "" }))).toEqual({ error: "One entry can hold at most a week." });
  });
});
