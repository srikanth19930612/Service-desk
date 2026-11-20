// Phase 265: the reference's on-hold reports under Request Timespent Reports: "Time elapsed under
// On-Hold Status, with the Group and the Technician assigned under On-Hold Status", and "Detailed
// On-hold Time Periods". For the requests raised in a period, worked out from each request's history in
// the working hours of its site, as the other time-spent reports (Phase 247). A hold is a stay in a
// status that stops the clock.
import type { ScopedUser } from "@/lib/requests/scope";
import { holdSegments, valueAt } from "@/lib/requests/time-elapsed";
import { loadElapsedRequests, type ElapsedPeriod } from "./time-elapsed-report";

export const ON_HOLD_VIEWS = { time: "Time elapsed under on-hold status", periods: "Detailed on-hold time periods" } as const;
export type OnHoldView = keyof typeof ON_HOLD_VIEWS;
export const isOnHoldView = (v: unknown): v is OnHoldView => typeof v === "string" && Object.hasOwn(ON_HOLD_VIEWS, v);

/** A request's time on hold under one status, group and technician; `times` counts the parts of holds with them. */
export type HoldPart = { status: string | null; group: string | null; technician: string | null; minutes: number; times: number };
/** One hold from start to end, with the group and the technician it began with. */
export type HoldPeriod = { status: string | null; group: string | null; technician: string | null; from: Date; to: Date; minutes: number; ongoing: boolean };
export type HoldRow = { id: string; number: number; ref: string; subject: string; parts: HoldPart[]; periods: HoldPeriod[] };
/** Each on-hold status across the requests: its time, how many holds, and how many requests. */
export type HoldTotal = { status: string | null; minutes: number; holds: number; requests: number };

/** The requests raised in the period that were ever on hold, with their holds; requests never on hold are left out. */
export async function onHoldReport(user: ScopedUser, period: ElapsedPeriod, now = new Date(), zone?: string) {
  const { requests, capped, onHold } = await loadElapsedRequests(user, period, now, zone);
  const rows: HoldRow[] = [];
  const totals = new Map<string | null, HoldTotal>();
  for (const r of requests) {
    const holds = r.status.filter((s) => onHold(s.value) && s.to > s.from);
    if (!holds.length) continue;
    const parts = new Map<string, HoldPart>();
    for (const seg of holdSegments(holds, r.group, r.technician)) {
      const key = JSON.stringify([seg.status, seg.group, seg.technician]);
      const p = parts.get(key) ?? { status: seg.status, group: seg.group, technician: seg.technician, minutes: 0, times: 0 };
      p.minutes += Math.max(0, r.measure(seg.from, seg.to));
      p.times += 1;
      parts.set(key, p);
    }
    const last = r.status.at(-1);
    const periods: HoldPeriod[] = holds.map((h) => ({
      status: h.value,
      group: valueAt(r.group, h.from),
      technician: valueAt(r.technician, h.from),
      from: h.from,
      to: h.to,
      minutes: Math.max(0, r.measure(h.from, h.to)),
      // The request's current status, while it is still open: the hold runs on.
      ongoing: h === last && !r.completed,
    }));
    for (const h of periods) {
      const t = totals.get(h.status) ?? { status: h.status, minutes: 0, holds: 0, requests: 0 };
      t.minutes += h.minutes;
      t.holds += 1;
      totals.set(h.status, t);
    }
    for (const status of new Set(periods.map((h) => h.status))) totals.get(status)!.requests += 1;
    rows.push({ id: r.id, number: r.number, ref: r.ref, subject: r.subject, parts: [...parts.values()].sort((a, b) => b.minutes - a.minutes), periods });
  }
  const summary = [...totals.values()].sort((a, b) => b.minutes - a.minutes || b.requests - a.requests);
  return { rows, summary, capped, counted: requests.length };
}
