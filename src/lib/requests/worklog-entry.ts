// Phase 245: the reference's Add Worklog: who did the work (its owner), when (its executed time, a
// start and an end), the time it took (entered, else worked out from the start and end in working
// hours unless non-operational hours are included), and its charges (the owner's cost per hour times
// the time, plus other charges). Pure.

/** As costs.ts's labourCost (which loads the database client): minutes x the hourly rate, to the cent. */
const labourCost = (minutes: number, rate: number | null) => Math.round((minutes / 60) * (rate ?? 0) * 100) / 100;

/** Working minutes between two moments (the request's site calendar). */
export type Measure = (from: Date, to: Date) => number;

export type WorklogSpanInput = {
  /** The time taken as typed; both blank means "work it out". */
  hours: string;
  minutes: string;
  start: Date | null;
  end: Date | null;
  includeNonOperational: boolean;
};

export type WorklogSpan = { minutes: number; startedAt: Date; endedAt: Date };
export type WorklogSpanError = { error: string; field: "minutes" | "start" | "end" };

const MAX_MINUTES = 24 * 60 * 7;

/** The time taken as typed: null when both boxes are blank, NaN when unreadable. */
export function enteredMinutes(hours: string, minutes: string): number | null {
  const h = hours.trim();
  const m = minutes.trim();
  if (!h && !m) return null;
  const hn = h ? Number(h) : 0;
  const mn = m ? Number(m) : 0;
  if (!Number.isFinite(hn) || !Number.isFinite(mn) || hn < 0 || mn < 0) return Number.NaN;
  return Math.round(hn * 60 + mn);
}

/**
 * When the work was done and how long it took:
 * - a start and an end: the span between them; the time taken is as typed, else the working time
 *   between them (or every minute, with non-operational hours included);
 * - a start alone, or an end alone: the time taken (required) from it, or up to it;
 * - neither: the time taken (required), ending now.
 */
export function worklogSpan(input: WorklogSpanInput, now: Date, measure: Measure): WorklogSpan | WorklogSpanError {
  const { start, end } = input;
  if (start && Number.isNaN(start.getTime())) return { error: "Enter a valid start.", field: "start" };
  if (end && Number.isNaN(end.getTime())) return { error: "Enter a valid end.", field: "end" };
  if (end && end.getTime() > now.getTime() + 60_000) return { error: "The work cannot end in the future.", field: "end" };
  const typed = enteredMinutes(input.hours, input.minutes);
  if (Number.isNaN(typed)) return { error: "Enter the time taken in hours and minutes.", field: "minutes" };
  if (start && end) {
    if (end <= start) return { error: "The end must be after the start.", field: "end" };
    const worked = input.includeNonOperational ? Math.round((end.getTime() - start.getTime()) / 60_000) : measure(start, end);
    const minutes = typed ?? worked;
    if (minutes < 1) {
      return typed === null
        ? { error: "There is no working time between the start and the end. Tick Include non operational hours, or enter the time taken.", field: "minutes" }
        : { error: "Enter at least one minute.", field: "minutes" };
    }
    if (minutes > MAX_MINUTES) return { error: "One entry can hold at most a week.", field: "minutes" };
    return { minutes, startedAt: start, endedAt: end };
  }
  if (typed === null) return { error: "Enter the time taken.", field: "minutes" };
  if (typed < 1) return { error: "Enter at least one minute.", field: "minutes" };
  if (typed > MAX_MINUTES) return { error: "One entry can hold at most a week.", field: "minutes" };
  if (start) {
    const endedAt = new Date(start.getTime() + typed * 60_000);
    if (endedAt.getTime() > now.getTime() + 60_000) return { error: "The work cannot end in the future.", field: "start" };
    return { minutes: typed, startedAt: start, endedAt };
  }
  const endedAt = end ?? now;
  return { minutes: typed, startedAt: new Date(endedAt.getTime() - typed * 60_000), endedAt };
}

export const isSpanError = (s: WorklogSpan | WorklogSpanError): s is WorklogSpanError => "error" in s;

/** The reference's charges: Tech charges = time taken x cost per hour; Total = Tech + Other charges. */
export function worklogCharges(minutes: number, ratePerHour: number | null, otherCharges: number) {
  const tech = labourCost(minutes, ratePerHour);
  return { tech, other: otherCharges, total: Math.round((tech + otherCharges) * 100) / 100 };
}

/** The tab's totals, as the reference lays them out: the technicians' time and charges, the other charges, and the whole. */
export function worklogSummary(logs: readonly { minutes: number; cost: unknown; otherCharges: unknown }[]) {
  const round = (n: number) => Math.round(n * 100) / 100;
  const minutes = logs.reduce((n, l) => n + l.minutes, 0);
  const tech = round(logs.reduce((n, l) => n + Number(l.cost), 0));
  const other = round(logs.reduce((n, l) => n + Number(l.otherCharges), 0));
  return { technicians: { minutes, charges: tech }, others: { charges: other }, total: { minutes, charges: round(tech + other) } };
}
