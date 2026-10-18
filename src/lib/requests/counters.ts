// Request metrics kept up to date on every change, so reports can count reopenings, holds,
// reassignments and first-call resolution without replaying each request's history. Pure.

type Status = { id: string; statusType: string; stopTimer: boolean };
export type CounterState = {
  reopenCount: number;
  onHoldCount: number;
  onHoldMinutes: number;
  technicianReassignCount: number;
  groupReassignCount: number;
  updateCount: number;
  statusChangedAt: Date | null;
  firstCallResolved: boolean;
};

const onHold = (s: Status) => s.statusType === "IN_PROGRESS" && s.stopTimer;

/** The counters after one saved change from `before` to `after`. */
export function nextCounters(
  current: CounterState & { createdAt: Date },
  before: { status: Status; technicianId: string | null; groupId: string | null },
  after: { status: Status; technicianId: string | null; groupId: string | null },
  now: Date,
): CounterState {
  // Only the counter fields: `current` may be a whole request row.
  const c: CounterState = {
    reopenCount: current.reopenCount,
    onHoldCount: current.onHoldCount,
    onHoldMinutes: current.onHoldMinutes,
    technicianReassignCount: current.technicianReassignCount,
    groupReassignCount: current.groupReassignCount,
    updateCount: current.updateCount + 1,
    statusChangedAt: current.statusChangedAt,
    firstCallResolved: current.firstCallResolved,
  };
  if (before.technicianId && after.technicianId && before.technicianId !== after.technicianId) c.technicianReassignCount += 1;
  if (before.groupId && after.groupId && before.groupId !== after.groupId) c.groupReassignCount += 1;
  if (before.status.id !== after.status.id) {
    if (onHold(before.status)) {
      const since = current.statusChangedAt ?? current.createdAt;
      c.onHoldMinutes += Math.max(0, Math.round((now.getTime() - since.getTime()) / 60_000));
    }
    if (onHold(after.status) && !onHold(before.status)) c.onHoldCount += 1;
    const reopening = before.status.statusType === "COMPLETED" && after.status.statusType !== "COMPLETED";
    const completing = before.status.statusType !== "COMPLETED" && after.status.statusType === "COMPLETED";
    if (reopening) {
      c.reopenCount += 1;
      c.firstCallResolved = false;
    }
    if (completing) c.firstCallResolved = c.reopenCount === 0 && c.technicianReassignCount === 0 && c.groupReassignCount === 0;
    c.statusChangedAt = now;
  }
  return c;
}
