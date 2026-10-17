// Time buckets for time-series reports, in one stated time zone. Pure, so it is unit tested.
import { DateTime } from "luxon";

export type Interval = "day" | "week" | "month";

const unit = { day: "day", week: "week", month: "month" } as const;

export function bucketKey(d: Date, interval: Interval, zone: string) {
  return DateTime.fromJSDate(d, { zone }).startOf(unit[interval]).toISODate()!;
}

export function bucketLabel(key: string, interval: Interval, zone: string) {
  const d = DateTime.fromISO(key, { zone });
  return interval === "month" ? d.toFormat("LLL yyyy") : interval === "week" ? `Week of ${d.toFormat("d LLL")}` : d.toFormat("d LLL");
}

/** Every bucket from the first to the last date (or the given range), with zero counts filled in. */
export function bucketize(dates: Date[], interval: Interval, zone: string, from?: Date, to?: Date) {
  const counts = new Map<string, number>();
  for (const d of dates) {
    const k = bucketKey(d, interval, zone);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const sorted = [...counts.keys()].sort();
  const startKey = from ? bucketKey(from, interval, zone) : sorted[0];
  const endKey = to ? bucketKey(to, interval, zone) : sorted[sorted.length - 1];
  if (!startKey || !endKey) return [];
  const out: { key: string; label: string; value: number }[] = [];
  let cur = DateTime.fromISO(startKey, { zone });
  const end = DateTime.fromISO(endKey, { zone });
  for (let i = 0; cur <= end && i < 2000; i++, cur = cur.plus({ [`${interval}s`]: 1 })) {
    const k = cur.toISODate()!;
    out.push({ key: k, label: bucketLabel(k, interval, zone), value: counts.get(k) ?? 0 });
  }
  return out;
}
