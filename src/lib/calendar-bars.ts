// Bars on a calendar week (Phase 141, the release calendar): each item runs from its first to its
// last day (ISO dates, inclusive) and takes the first lane free on all the days it covers. Items
// starting earlier, then longer ones, are placed first, as the reference draws them.

export type BarItem<T> = { start: string; end: string; data: T };
export type BarSegment<T> = {
  data: T;
  /** First column in the week, from 0. */
  col: number;
  /** Days covered within the week. */
  span: number;
  /** Row of bars, from 0. */
  lane: number;
  /** The item began before this week / goes on after it. */
  fromBefore: boolean;
  toAfter: boolean;
};

/** Days since 1970-01-01 for an ISO date (yyyy-MM-dd). */
export function dayNumber(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

/** The bars of `items` in the `days` days from `weekStart`. An end before the start counts as the start day. */
export function layoutWeek<T>(weekStart: string, items: BarItem<T>[], days = 7): BarSegment<T>[] {
  const first = dayNumber(weekStart);
  const last = first + days - 1;
  const placed = items
    .map((item) => {
      const a = dayNumber(item.start);
      return { item, a, b: Math.max(a, dayNumber(item.end)) };
    })
    .filter((x) => x.a <= last && x.b >= first)
    .sort((x, y) => x.a - y.a || y.b - y.a - (x.b - x.a));
  // The last column each lane is taken up to.
  const laneEnds: number[] = [];
  return placed.map((x) => {
    const col = Math.max(x.a, first) - first;
    const end = Math.min(x.b, last) - first;
    let lane = laneEnds.findIndex((taken) => taken < col);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else laneEnds[lane] = end;
    return { data: x.item.data, col, span: end - col + 1, lane, fromBefore: x.a < first, toAfter: x.b > last };
  });
}
