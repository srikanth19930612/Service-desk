// When a report schedule runs next. Pure, so it is unit tested. Wall-clock time in the
// schedule's zone, so 08:00 stays 08:00 across daylight-saving changes.
import { DateTime } from "luxon";

export type ScheduleTiming = { frequency: "DAILY" | "WEEKLY" | "MONTHLY"; day: number; hour: number; timeZone: string };

/** The first run strictly after `after`. */
export function nextRunAfter(s: ScheduleTiming, after: Date): Date {
  const base = DateTime.fromJSDate(after, { zone: s.timeZone });
  for (let i = 0; i <= 62; i++) {
    const d = base.startOf("day").plus({ days: i }).set({ hour: s.hour, minute: 0, second: 0, millisecond: 0 });
    if (d <= base) continue;
    if (s.frequency === "DAILY") return d.toJSDate();
    if (s.frequency === "WEEKLY" && d.weekday === s.day) return d.toJSDate();
    if (s.frequency === "MONTHLY" && d.day === s.day) return d.toJSDate();
  }
  throw new Error("No next run found.");
}
