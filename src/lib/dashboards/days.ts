// Phase 396: counting dates per calendar day, for thousands of rows. Asking the time-zone library for
// each row's own day took seconds at 50,000 requests, and the web server answers nobody meanwhile. Here
// it is asked once for each day's start, and the rows are compared as plain numbers.
import type { DateTime } from "luxon";

/**
 * How many of `dates` fall on each of `days`: consecutive days, oldest first, each in its own zone.
 * A day runs from its start to the next one's, so days of 23 or 25 hours count right.
 */
export function countByDay(dates: Iterable<Date>, days: DateTime[]): number[] {
  const out = new Array<number>(days.length).fill(0);
  if (!days.length) return out;
  const starts = days.map((d) => d.startOf("day").toMillis());
  const end = days[days.length - 1].startOf("day").plus({ days: 1 }).startOf("day").toMillis();
  for (const d of dates) {
    const t = d.getTime();
    if (t < starts[0] || t >= end) continue;
    // The last day that starts at or before it.
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (starts[mid] <= t) low = mid;
      else high = mid - 1;
    }
    out[low] += 1;
  }
  return out;
}
