// Phase 244: a request's Time Elapsed Analysis, in working time.
import { describe, expect, it } from "vitest";
import { businessMinutesBetween, type BusinessCalendar } from "./business-hours";
import { elapsedSummary, formatWorking, holdSegments, lifeEnd, movesOf, outsideHold, staysOf, sumByValue, timeByValue, valueAt, type Stay } from "./time-elapsed";

// The reference's demo desk: Monday to Friday, 09:00 to 18:00, in India.
const CAL: BusinessCalendar = {
  timeZone: "Asia/Kolkata",
  is24x7: false,
  days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: weekday >= 1 && weekday <= 5, startMinute: 540, endMinute: 1080 })),
  holidays: [],
};
const measure = (a: Date, b: Date) => businessMinutesBetween(a, b, CAL);
const ist = (s: string) => new Date(`${s}:00+05:30`);
const stay = (value: string | null, from: string, to: string): Stay => ({ value, from: ist(from), to: ist(to) });

describe("a request's time elapsed", () => {
  it("counts working time as the reference did for its demo request", () => {
    // Raised Monday 16 November 11:20, looked at Wednesday 18 November 10:43: 17 hours 23 minutes.
    expect(measure(ist("2026-11-16T11:20"), ist("2026-11-18T10:43"))).toBe(17 * 60 + 23);
    // Friday 17:00 to Monday 10:00: an hour each side of the weekend.
    expect(measure(ist("2026-11-20T17:00"), ist("2026-11-23T10:00"))).toBe(120);
    // A Saturday to a Sunday: nothing.
    expect(measure(ist("2026-11-21T10:00"), ist("2026-11-22T15:00"))).toBe(0);
  });

  it("reads a field's changes from the history", () => {
    const entries = [
      { createdAt: ist("2026-11-17T16:07"), changes: { changes: [{ field: "statusId", label: "Status", from: "Open", to: "On Hold" }, { field: "technicianId", label: "Technician", from: null, to: "Ann" }] } },
      { createdAt: ist("2026-11-17T16:08"), changes: { reason: "no field changes" } },
      { createdAt: ist("2026-11-17T16:09"), changes: null },
    ];
    expect(movesOf(entries, "statusId")).toEqual([{ at: ist("2026-11-17T16:07"), from: "Open", to: "On Hold" }]);
    expect(movesOf(entries, "technicianId")).toEqual([{ at: ist("2026-11-17T16:07"), from: null, to: "Ann" }]);
    expect(movesOf(entries, "groupId")).toEqual([]);
  });

  it("cuts a field's life into stays, an empty value counting as one", () => {
    const created = ist("2026-11-16T11:20");
    const end = ist("2026-11-18T10:43");
    expect(staysOf(created, end, [], "Open")).toEqual([{ value: "Open", from: created, to: end }]);
    const moves = [
      { at: ist("2026-11-17T16:08"), from: "On Hold", to: "Open" },
      { at: ist("2026-11-17T16:07"), from: "Open", to: "On Hold" },
      // Before the request was raised: left out.
      { at: ist("2026-11-15T10:00"), from: "Draft", to: "Open" },
    ];
    expect(staysOf(created, end, moves, "Open").map((s) => s.value)).toEqual(["Open", "On Hold", "Open"]);
    // Unassigned until a technician was picked, then unassigned again.
    const tech = staysOf(
      created,
      end,
      [
        { at: ist("2026-11-17T10:00"), from: null, to: "Ann" },
        { at: ist("2026-11-17T12:00"), from: "Ann", to: null },
      ],
      null,
    );
    expect(tech.map((s) => s.value)).toEqual([null, "Ann", null]);
  });

  it("adds up each value's time and stays, most first, marking the current one", () => {
    const rows = timeByValue([stay("Open", "2026-11-16T11:20", "2026-11-17T16:07"), stay("On Hold", "2026-11-17T16:07", "2026-11-17T16:08"), stay("Open", "2026-11-17T16:08", "2026-11-18T10:43")], measure);
    expect(rows).toEqual([
      { value: "Open", minutes: 17 * 60 + 22, visits: 2, current: true },
      { value: "On Hold", minutes: 1, visits: 1, current: false },
    ]);
  });

  it("works out the totals, leaving the time on hold out of assigned, response and resolution time", () => {
    const status = [stay("Open", "2026-11-16T11:20", "2026-11-17T16:07"), stay("On Hold", "2026-11-17T16:07", "2026-11-17T16:08"), stay("Open", "2026-11-17T16:08", "2026-11-18T10:43")];
    const base = {
      createdAt: ist("2026-11-16T11:20"),
      end: ist("2026-11-18T10:43"),
      status,
      group: [stay("Maintenance", "2026-11-16T11:20", "2026-11-18T10:43")],
      technician: [stay(null, "2026-11-16T11:20", "2026-11-18T10:43")],
      onHold: (s: string | null) => s === "On Hold",
      firstRespondedAt: null,
      resolvedAt: null,
      measure,
    };
    // The reference's figures for its demo request: life 17h 23m, total 17h 22m, all of it in Maintenance, no technician.
    expect(elapsedSummary(base)).toEqual({ life: 1043, total: 1042, onHold: 1, inGroups: 1042, byTechnicians: null, response: null, resolution: null });
    // Responded Tuesday 10:00; resolved Wednesday 10:00, after the minute on hold.
    const answered = elapsedSummary({ ...base, firstRespondedAt: ist("2026-11-17T10:00"), resolvedAt: ist("2026-11-18T10:00") });
    expect(answered.response).toBe(6 * 60 + 40 + 60);
    expect(answered.resolution).toBe(6 * 60 + 40 + 9 * 60 + 60 - 1);
    // Never on hold: no hold time at all.
    expect(elapsedSummary({ ...base, status: [stay("Open", "2026-11-16T11:20", "2026-11-18T10:43")] }).onHold).toBeNull();
  });

  it("leaves time on hold out of a measure", () => {
    const working = outsideHold(measure, [stay("On Hold", "2026-11-17T10:00", "2026-11-17T12:00")]);
    expect(working(ist("2026-11-17T09:00"), ist("2026-11-17T18:00"))).toBe(7 * 60);
    expect(working(ist("2026-11-17T10:30"), ist("2026-11-17T11:30"))).toBe(0);
  });

  it("ends a completed request's life at its completion", () => {
    const now = ist("2026-11-18T10:43");
    const closed = ist("2026-11-17T12:00");
    const resolved = ist("2026-11-17T11:00");
    expect(lifeEnd({ completed: true, closedAt: closed, resolvedAt: resolved }, now)).toEqual(closed);
    expect(lifeEnd({ completed: true, closedAt: null, resolvedAt: resolved }, now)).toEqual(resolved);
    expect(lifeEnd({ completed: false, closedAt: closed, resolvedAt: resolved }, now)).toEqual(now);
  });

  it("Phase 247: adds up many requests' times at each value, counting the requests that had it", () => {
    const a = [
      { value: "Open", minutes: 100, visits: 2, current: true },
      { value: null, minutes: 30, visits: 1, current: false },
    ];
    const b = [{ value: "Open", minutes: 50, visits: 1, current: false }];
    expect(sumByValue([a, b])).toEqual([
      { value: "Open", minutes: 150, visits: 3, requests: 2 },
      { value: null, minutes: 30, visits: 1, requests: 1 },
    ]);
    expect(sumByValue([])).toEqual([]);
  });

  it("shows working time as hours and minutes, never days", () => {
    expect(formatWorking(null)).toBe("—");
    expect(formatWorking(0)).toBe("Less than a minute");
    expect(formatWorking(45)).toBe("45m");
    expect(formatWorking(1043)).toBe("17h 23m");
    expect(formatWorking(3 * 540)).toBe("27h 0m");
  });
});

// Phase 265: holds cut wherever the group or the technician changed.
describe("hold segments", () => {
  const cut = (holds: Stay[], group: Stay[], technician: Stay[]) =>
    holdSegments(holds, group, technician).map((s) => [s.status, s.group, s.technician, s.from.toISOString().slice(11, 16), s.to.toISOString().slice(11, 16)]);
  const allDay = (value: string | null) => [stay(value, "2026-11-16T09:00", "2026-11-16T18:00")];
  // In UTC: 09:00 IST is 03:30, so the times read 3:30 earlier.

  it("splits a hold where the technician changed, and where the group changed", () => {
    const hold = [stay("On Hold", "2026-11-16T10:00", "2026-11-16T14:00")];
    const techs = [stay("Ann", "2026-11-16T09:00", "2026-11-16T12:00"), stay("Bob", "2026-11-16T12:00", "2026-11-16T18:00")];
    expect(cut(hold, allDay("Desk"), techs)).toEqual([
      ["On Hold", "Desk", "Ann", "04:30", "06:30"],
      ["On Hold", "Desk", "Bob", "06:30", "08:30"],
    ]);
    const groups = [stay("Desk", "2026-11-16T09:00", "2026-11-16T11:00"), stay("Network", "2026-11-16T11:00", "2026-11-16T18:00")];
    expect(cut(hold, groups, allDay("Ann")).map((s) => s[1])).toEqual(["Desk", "Network"]);
  });

  it("cuts once when both change together, and not at all at the hold's own start or end", () => {
    const hold = [stay("On Hold", "2026-11-16T10:00", "2026-11-16T14:00")];
    const groups = [stay("Desk", "2026-11-16T09:00", "2026-11-16T12:00"), stay("Network", "2026-11-16T12:00", "2026-11-16T18:00")];
    const techs = [stay("Ann", "2026-11-16T09:00", "2026-11-16T12:00"), stay(null, "2026-11-16T12:00", "2026-11-16T18:00")];
    expect(cut(hold, groups, techs)).toEqual([
      ["On Hold", "Desk", "Ann", "04:30", "06:30"],
      ["On Hold", "Network", null, "06:30", "08:30"],
    ]);
    // Put on hold and given to Bob in one update; back from hold and given to Cy in another.
    const atEdges = [stay("Ann", "2026-11-16T09:00", "2026-11-16T10:00"), stay("Bob", "2026-11-16T10:00", "2026-11-16T14:00"), stay("Cy", "2026-11-16T14:00", "2026-11-16T18:00")];
    expect(cut(hold, allDay("Desk"), atEdges)).toEqual([["On Hold", "Desk", "Bob", "04:30", "08:30"]]);
  });

  it("keeps separate holds apart, a hold from the start, and one running to the end; drops a hold of no length", () => {
    const holds = [stay("On Hold", "2026-11-16T09:00", "2026-11-16T10:00"), stay("Awaiting vendor", "2026-11-16T15:00", "2026-11-16T18:00"), stay("On Hold", "2026-11-16T12:00", "2026-11-16T12:00")];
    expect(cut(holds, allDay(null), allDay(null))).toEqual([
      ["On Hold", null, null, "03:30", "04:30"],
      ["Awaiting vendor", null, null, "09:30", "12:30"],
    ]);
  });

  it("reads a field's value at a moment, past a stay of no length", () => {
    const techs = [stay("Ann", "2026-11-16T09:00", "2026-11-16T12:00"), stay("Bob", "2026-11-16T12:00", "2026-11-16T12:00"), stay("Cy", "2026-11-16T12:00", "2026-11-16T18:00")];
    expect(valueAt(techs, ist("2026-11-16T12:00"))).toBe("Cy");
    expect(valueAt(techs, ist("2026-11-16T11:59"))).toBe("Ann");
    expect(valueAt(techs, ist("2026-11-16T18:00"))).toBe("Cy");
    expect(valueAt([], ist("2026-11-16T12:00"))).toBeNull();
  });
});
describe("Phase 271: who made each change", () => {
  const created = ist("2026-11-16T11:20");
  const end = ist("2026-11-18T10:43");

  it("carries the person from the history to the stays they began, never to the first", () => {
    const entries = [
      { createdAt: ist("2026-11-16T12:00"), changes: { changes: [{ field: "statusId", from: "Open", to: "On Hold" }] }, by: "Ann" },
      { createdAt: ist("2026-11-17T09:30"), changes: { changes: [{ field: "statusId", from: "On Hold", to: "Open" }, { field: "groupId", from: null, to: "Network" }] }, by: null },
    ];
    const moves = movesOf(entries, "statusId");
    expect(moves.map((m) => m.by)).toEqual(["Ann", null]);
    const stays = staysOf(created, end, moves, "Open");
    expect(stays.map((s) => [s.value, s.by])).toEqual([
      ["Open", undefined],
      ["On Hold", "Ann"],
      ["Open", null],
    ]);
    // The first stay began with the request: no person of its own.
    expect("by" in stays[0]).toBe(false);
    expect(staysOf(created, end, movesOf(entries, "groupId"), "Network").map((s) => s.by)).toEqual([undefined, null]);
  });

  it("adds no person when the history was read without them, as before", () => {
    const moves = movesOf([{ createdAt: ist("2026-11-16T12:00"), changes: { changes: [{ field: "groupId", from: null, to: "Network" }] } }], "groupId");
    expect(moves).toEqual([{ at: ist("2026-11-16T12:00"), from: null, to: "Network" }]);
    expect("by" in moves[0]).toBe(false);
    expect(staysOf(created, end, moves, "Network").some((s) => "by" in s)).toBe(false);
  });
});