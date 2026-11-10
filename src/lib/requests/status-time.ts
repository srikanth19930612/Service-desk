// Time a request spent in each status ("time elapsed analysis"), from its history. Pure.

export type StatusMove = { at: Date; from: string | null; to: string | null };
export type StatusTime = { status: string; ms: number; visits: number; current: boolean };

/**
 * Walks the status changes in time order: the request was in its first status from creation
 * until the first change, and so on; the last status runs until `now`. When there were no
 * changes, all the time is in the current status.
 */
export function timeInStatus(createdAt: Date, moves: StatusMove[], currentStatus: string, now: Date): StatusTime[] {
  const sorted = [...moves].filter((m) => m.at >= createdAt).sort((a, b) => a.at.getTime() - b.at.getTime());
  const totals = new Map<string, StatusTime>();
  const add = (status: string, ms: number, visit: boolean) => {
    const t = totals.get(status) ?? { status, ms: 0, visits: 0, current: false };
    t.ms += Math.max(ms, 0);
    if (visit) t.visits += 1;
    totals.set(status, t);
  };
  let status = sorted[0]?.from ?? currentStatus;
  let since = createdAt;
  add(status, 0, true);
  for (const m of sorted) {
    add(status, m.at.getTime() - since.getTime(), false);
    status = m.to ?? status;
    since = m.at;
    add(status, 0, true);
  }
  add(status, now.getTime() - since.getTime(), false);
  totals.get(status)!.current = true;
  return [...totals.values()].sort((a, b) => b.ms - a.ms);
}

/** Status changes as stored in request history entries (`changes.changes[]`, field "statusId"). */
export function movesFromHistory(entries: { createdAt: Date; changes: unknown }[]): StatusMove[] {
  return entries.flatMap((e) => {
    const list = (e.changes as { changes?: unknown } | null)?.changes;
    if (!Array.isArray(list)) return [];
    return list
      .filter((f): f is { field: string; from: string | null; to: string | null } => Boolean(f) && typeof f === "object" && (f as { field?: unknown }).field === "statusId")
      .map((f) => ({ at: e.createdAt, from: f.from ?? null, to: f.to ?? null }));
  });
}

/** "2d 3h", "4h 10m", "12m" — for durations of any length. */
export function formatSpan(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}
