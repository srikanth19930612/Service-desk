import { describe, expect, it } from "vitest";
import { nextCounters, type CounterState } from "./counters";

const open = { id: "open", statusType: "IN_PROGRESS", stopTimer: false };
const hold = { id: "hold", statusType: "IN_PROGRESS", stopTimer: true };
const done = { id: "done", statusType: "COMPLETED", stopTimer: true };
const zero: CounterState & { createdAt: Date } = {
  reopenCount: 0,
  onHoldCount: 0,
  onHoldMinutes: 0,
  technicianReassignCount: 0,
  groupReassignCount: 0,
  updateCount: 0,
  statusChangedAt: null,
  firstCallResolved: false,
  createdAt: new Date("2026-10-18T08:00:00Z"),
};
const at = (h: number) => new Date(Date.UTC(2026, 9, 18, h));

describe("request counters", () => {
  it("counts holds and the time spent on hold", () => {
    const a = nextCounters(zero, { status: open, technicianId: "t", groupId: "g" }, { status: hold, technicianId: "t", groupId: "g" }, at(9));
    expect(a).toMatchObject({ onHoldCount: 1, updateCount: 1, statusChangedAt: at(9) });
    const b = nextCounters({ ...a, createdAt: zero.createdAt }, { status: hold, technicianId: "t", groupId: "g" }, { status: open, technicianId: "t", groupId: "g" }, at(12));
    expect(b).toMatchObject({ onHoldCount: 1, onHoldMinutes: 180 });
  });

  it("counts reassignments (not the first assignment) and decides first-call resolution", () => {
    const first = nextCounters(zero, { status: open, technicianId: null, groupId: null }, { status: open, technicianId: "t1", groupId: "g1" }, at(9));
    expect(first).toMatchObject({ technicianReassignCount: 0, groupReassignCount: 0 });
    const solved = nextCounters({ ...first, createdAt: zero.createdAt }, { status: open, technicianId: "t1", groupId: "g1" }, { status: done, technicianId: "t1", groupId: "g1" }, at(10));
    expect(solved.firstCallResolved).toBe(true);
    const reopened = nextCounters({ ...solved, createdAt: zero.createdAt }, { status: done, technicianId: "t1", groupId: "g1" }, { status: open, technicianId: "t2", groupId: "g1" }, at(11));
    expect(reopened).toMatchObject({ reopenCount: 1, technicianReassignCount: 1, firstCallResolved: false });
    const again = nextCounters({ ...reopened, createdAt: zero.createdAt }, { status: open, technicianId: "t2", groupId: "g1" }, { status: done, technicianId: "t2", groupId: "g1" }, at(12));
    expect(again.firstCallResolved).toBe(false);
  });
});
