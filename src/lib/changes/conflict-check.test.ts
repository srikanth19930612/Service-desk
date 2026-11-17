// Phase 206: what Refresh schedule conflicts says.
import { describe, expect, it } from "vitest";
import { conflictCheckMessage } from "@/lib/changes/conflict-check";

const none = { freezes: 0, outsideMaintenance: false, overlapping: 0 };

describe("Refresh schedule conflicts", () => {
  it("says there is nothing to check without a schedule", () => {
    expect(conflictCheckMessage(false, { ...none, freezes: 2 })).toBe("Schedule conflicts checked: the change has no scheduled start and end yet, so there is nothing to check.");
  });

  it("says when the schedule is clear", () => {
    expect(conflictCheckMessage(true, none)).toBe("Schedule conflicts checked: none. The schedule is clear of freeze windows, within the maintenance windows that apply, and no other change is scheduled at the same time.");
  });

  it("names what it found", () => {
    expect(conflictCheckMessage(true, { ...none, freezes: 1 })).toBe("Schedule conflicts checked: a freeze window, as shown below.");
    expect(conflictCheckMessage(true, { freezes: 2, outsideMaintenance: true, overlapping: 0 })).toBe("Schedule conflicts checked: 2 freeze windows and the maintenance windows, as shown below.");
    expect(conflictCheckMessage(true, { freezes: 1, outsideMaintenance: true, overlapping: 3 })).toBe("Schedule conflicts checked: a freeze window, the maintenance windows and 3 other changes at the same time, as shown below.");
    expect(conflictCheckMessage(true, { ...none, overlapping: 1 })).toBe("Schedule conflicts checked: another change at the same time, as shown below.");
  });
});
