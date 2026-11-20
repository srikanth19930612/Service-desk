import { describe, expect, it } from "vitest";
import { basisDate, movedHistory } from "./leave-basis";

// Phase 258: which date each basis looks at, and the history of a move.
describe("request ownership on leave", () => {
  const dates = { createdAt: new Date("2026-11-20T04:00:00Z"), dueAt: new Date("2026-11-23T10:00:00Z"), at: new Date("2026-11-21T08:00:00Z") };

  it("looks at the created date, the due date or the moment of assignment", () => {
    expect(basisDate("created", dates)).toEqual(dates.createdAt);
    expect(basisDate("due", dates)).toEqual(dates.dueAt);
    expect(basisDate("assignment", dates)).toEqual(dates.at);
    expect(basisDate("due", { ...dates, dueAt: null })).toBeNull();
  });

  it("records who was on leave, the basis and the date, and the technician field cleared", () => {
    const h = movedHistory({ technicianId: "t1", name: "Ann Lee", basis: "due", date: dates.dueAt });
    expect(h.reason).toMatch(/^Ann Lee is on leave at the request's due date \(.+\), so it was moved to unassigned\.$/);
    expect(h.changes).toEqual([{ field: "technicianId", label: "Technician", from: "Ann Lee", to: null }]);
  });
});
