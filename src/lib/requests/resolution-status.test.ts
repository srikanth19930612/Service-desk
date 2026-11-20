// Phase 249: the Resolution form's Request status.
import { describe, expect, it } from "vitest";
import { resolutionStatusChoices, type StatusChoice } from "./resolution-status";

const s = (value: string, label: string, statusType: "IN_PROGRESS" | "COMPLETED", systemKey: string | null = value): StatusChoice => ({ value, label, statusType, systemKey });
const ALL = [s("open", "Open", "IN_PROGRESS"), s("in_progress", "In Progress", "IN_PROGRESS"), s("resolved", "Resolved", "COMPLETED"), s("closed", "Closed", "COMPLETED"), s("custom", "Waiting on vendor", "IN_PROGRESS", null)];

describe("the Resolution form's Request status", () => {
  it("offers the allowed statuses, the current one marked, and starts at Resolved", () => {
    expect(resolutionStatusChoices(ALL, "open", true)).toEqual({
      options: [
        { value: "open", label: "Open (as now)" },
        { value: "in_progress", label: "In Progress" },
        { value: "resolved", label: "Resolved" },
        { value: "closed", label: "Closed" },
        { value: "custom", label: "Waiting on vendor" },
      ],
      defaultValue: "resolved",
    });
  });

  it("leaves completed statuses to people who may close, starting them at the current status", () => {
    const r = resolutionStatusChoices(ALL, "open", false);
    expect(r.options.map((o) => o.value)).toEqual(["open", "in_progress", "custom"]);
    expect(r.defaultValue).toBe("open");
  });

  it("keeps a completed current status listed, and starts there when Resolved is not offered", () => {
    const r = resolutionStatusChoices([s("closed", "Closed", "COMPLETED"), s("open", "Open", "IN_PROGRESS")], "closed", false);
    expect(r.options).toEqual([
      { value: "closed", label: "Closed (as now)" },
      { value: "open", label: "Open" },
    ]);
    expect(r.defaultValue).toBe("closed");
  });

  it("does not start at Resolved when the request is already resolved", () => {
    expect(resolutionStatusChoices(ALL, "resolved", true).defaultValue).toBe("resolved");
  });
});
