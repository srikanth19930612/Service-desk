// Phase 244: the reference's Time Elapsed Analysis: a request's life by status, by group and by
// technician, with its totals, all in working time of the request's calendar (the reference's figures
// for its demo request matched its 09:00-18:00 working days, not the clock). Pure.

/** `by`: who made the change, when the history it came from was read with its people (Phase 271). */
export type FieldMove = { at: Date; from: string | null; to: string | null; by?: string | null };
/**
 * One stay of a field at one value; null is a value too (no group, unassigned). `by`: who made the
 * change that began it, when known (never on the first stay, which began with the request).
 */
export type Stay = { value: string | null; from: Date; to: Date; by?: string | null };
/** Working minutes between two moments. */
export type Measure = (from: Date, to: Date) => number;

/** The request fields the analysis follows, as their history records them. */
export const ELAPSED_FIELDS = { statusId: "Status", groupId: "Group", technicianId: "Technician" } as const;
export type ElapsedField = keyof typeof ELAPSED_FIELDS;

/** A field's changes as stored in request history entries (`changes.changes[]`). */
export function movesOf(entries: readonly { createdAt: Date; changes: unknown; by?: string | null }[], field: ElapsedField): FieldMove[] {
  return entries.flatMap((e) => {
    const list = (e.changes as { changes?: unknown } | null)?.changes;
    if (!Array.isArray(list)) return [];
    return list
      .filter((f): f is { field: string; from: string | null; to: string | null } => Boolean(f) && typeof f === "object" && (f as { field?: unknown }).field === field)
      .map((f) => ({ at: e.createdAt, from: f.from ?? null, to: f.to ?? null, ...(e.by !== undefined ? { by: e.by } : {}) }));
  });
}

/**
 * A field's stays from the request's creation to `end`: its first value (the first change's "from",
 * else the value it has now) until the first change, each change starting the next stay, the last
 * running to `end`. Changes outside that span are left out; changes at one moment keep their order.
 */
export function staysOf(createdAt: Date, end: Date, moves: readonly FieldMove[], current: string | null): Stay[] {
  const sorted = moves
    .map((m, i) => ({ m, i }))
    .filter(({ m }) => m.at >= createdAt && m.at <= end)
    .sort((a, b) => a.m.at.getTime() - b.m.at.getTime() || a.i - b.i)
    .map(({ m }) => m);
  const stays: Stay[] = [];
  let value = sorted.length ? sorted[0].from : current;
  let since = createdAt;
  // Who began the stay, carried only when the move knew it.
  let by: { by?: string | null } = {};
  for (const m of sorted) {
    stays.push({ value, from: since, to: m.at, ...by });
    value = m.to;
    since = m.at;
    by = m.by !== undefined ? { by: m.by } : {};
  }
  stays.push({ value, from: since, to: end < since ? since : end, ...by });
  return stays;
}

/** The working minutes of the given stays that overlap a stay. */
function overlap(s: Stay, others: readonly Stay[], measure: Measure) {
  let total = 0;
  for (const o of others) {
    const from = o.from > s.from ? o.from : s.from;
    const to = o.to < s.to ? o.to : s.to;
    if (to > from) total += measure(from, to);
  }
  return total;
}

/** A measure that leaves out the time spent on hold. */
export const outsideHold = (measure: Measure, hold: readonly Stay[]): Measure => (from, to) => Math.max(0, measure(from, to) - overlap({ value: null, from, to }, hold, measure));

export type ValueTime = { value: string | null; minutes: number; visits: number; current: boolean };

/** The time at each value, most first; a value the request went back to counts each stay. The last stay's value is the current one. */
export function timeByValue(stays: readonly Stay[], measure: Measure): ValueTime[] {
  const totals = new Map<string | null, ValueTime>();
  for (const s of stays) {
    const t = totals.get(s.value) ?? { value: s.value, minutes: 0, visits: 0, current: false };
    t.minutes += Math.max(0, measure(s.from, s.to));
    t.visits += 1;
    totals.set(s.value, t);
  }
  const last = stays.at(-1);
  if (last) totals.get(last.value)!.current = true;
  return [...totals.values()].sort((a, b) => b.minutes - a.minutes || Number(b.current) - Number(a.current));
}

/** Phase 247: many requests' times at each value added up: the time, the stays and how many requests had it; most first. */
export function sumByValue(lists: readonly (readonly ValueTime[])[]) {
  const totals = new Map<string | null, { value: string | null; minutes: number; visits: number; requests: number }>();
  for (const list of lists) {
    for (const v of list) {
      const t = totals.get(v.value) ?? { value: v.value, minutes: 0, visits: 0, requests: 0 };
      t.minutes += v.minutes;
      t.visits += v.visits;
      t.requests += 1;
      totals.set(v.value, t);
    }
  }
  return [...totals.values()].sort((a, b) => b.minutes - a.minutes || b.requests - a.requests);
}

// Phase 265: the reference's on-hold reports -----------------------------------------------------

/** The value a field had at moment `t`: the stay holding it (a stay of no length holds nothing). */
export function valueAt(stays: readonly Stay[], t: Date): string | null {
  const s = stays.find((x) => x.from <= t && t < x.to) ?? stays.filter((x) => x.from <= t).at(-1);
  return s?.value ?? null;
}

/** A part of a hold with one group and one technician throughout. */
export type HoldSegment = { status: string | null; group: string | null; technician: string | null; from: Date; to: Date };

/**
 * The holds (stays in a status that stops the clock), each cut wherever the group or the technician
 * changed during it. A hold or part of no length is left out: a change made at the very moment a hold
 * began or ended starts or ends it, and adds nothing.
 */
export function holdSegments(holds: readonly Stay[], group: readonly Stay[], technician: readonly Stay[]): HoldSegment[] {
  const out: HoldSegment[] = [];
  for (const h of holds) {
    const inside = [...group, ...technician].map((s) => s.from).filter((t) => t > h.from && t < h.to);
    const cuts = [...new Set([h.from, ...inside, h.to].map((t) => t.getTime()))].sort((a, b) => a - b).map((t) => new Date(t));
    for (let i = 0; i + 1 < cuts.length; i++) {
      const from = cuts[i];
      out.push({ status: h.value, group: valueAt(group, from), technician: valueAt(technician, from), from, to: cuts[i + 1] });
    }
  }
  return out;
}

/** Null where there is no such time (never on hold, never in a group, no response yet). */
export type ElapsedSummary = { life: number; total: number; onHold: number | null; inGroups: number | null; byTechnicians: number | null; response: number | null; resolution: number | null };

/**
 * The totals: the life of the request (creation to `end`), the time on hold (stays in a status that
 * stops the clock), the total less that hold, the time with a group and with a technician (hold left
 * out, as the reference's group and technician times read), and the time to the first response and to
 * resolution (hold left out, as the SLA clock leaves it out).
 */
export function elapsedSummary(input: {
  createdAt: Date;
  end: Date;
  status: readonly Stay[];
  group: readonly Stay[];
  technician: readonly Stay[];
  onHold: (status: string | null) => boolean;
  firstRespondedAt: Date | null;
  resolvedAt: Date | null;
  measure: Measure;
}): ElapsedSummary {
  const { createdAt, end, measure } = input;
  const hold = input.status.filter((s) => input.onHold(s.value));
  const working = outsideHold(measure, hold);
  const sum = (stays: readonly Stay[], m: Measure) => stays.reduce((n, s) => n + m(s.from, s.to), 0);
  const life = measure(createdAt, end);
  const onHold = sum(hold, measure);
  const assigned = (stays: readonly Stay[]) => {
    const held = stays.filter((s) => s.value !== null);
    return held.length ? sum(held, working) : null;
  };
  return {
    life,
    total: Math.max(0, life - onHold),
    onHold: hold.length ? onHold : null,
    inGroups: assigned(input.group),
    byTechnicians: assigned(input.technician),
    response: input.firstRespondedAt && input.firstRespondedAt >= createdAt ? working(createdAt, input.firstRespondedAt) : null,
    resolution: input.resolvedAt && input.resolvedAt >= createdAt ? working(createdAt, input.resolvedAt) : null,
  };
}

/** Where the request's life ends: at completion for a completed request, else now. */
export function lifeEnd(r: { completed: boolean; closedAt: Date | null; resolvedAt: Date | null }, now: Date): Date {
  return r.completed ? (r.closedAt ?? r.resolvedAt ?? now) : now;
}

/** Working minutes as hours and minutes ("17h 22m", "45m"); under a minute, and none, as words. */
export function formatWorking(minutes: number | null): string {
  if (minutes === null) return "—";
  if (minutes < 1) return "Less than a minute";
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
