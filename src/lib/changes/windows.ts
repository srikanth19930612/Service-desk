// Freeze and maintenance window maths. Pure (no database), so it is unit tested directly.
// Occurrences keep the first occurrence's wall-clock start time in the window's time zone,
// so a "Saturday 00:00" window stays at midnight across daylight-saving changes.
import { DateTime } from "luxon";

export type WindowDef = {
  id: string;
  name: string;
  kind: "FREEZE" | "MAINTENANCE";
  startsAt: Date;
  durationMinutes: number;
  recurrence: "NONE" | "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
  interval: number;
  weekdays: number[];
  until: Date | null;
  timeZone: string;
  changeTypeIds: string[];
  isActive: boolean;
};

export type Occurrence = { start: Date; end: Date };

/** Safety cap on days walked when expanding one window. */
const MAX_DAYS = 3700;

export function appliesTo(w: WindowDef, changeTypeId: string | null) {
  return w.isActive && (w.changeTypeIds.length === 0 || (changeTypeId !== null && w.changeTypeIds.includes(changeTypeId)));
}

/** Occurrences of `w` that overlap [from, to). */
export function occurrences(w: WindowDef, from: Date, to: Date): Occurrence[] {
  if (w.durationMinutes <= 0 || to <= from) return [];
  const first = DateTime.fromJSDate(w.startsAt, { zone: w.timeZone });
  const make = (start: DateTime): Occurrence => ({ start: start.toJSDate(), end: start.plus({ minutes: w.durationMinutes }).toJSDate() });
  const overlaps = (o: Occurrence) => o.start < to && o.end > from;

  if (w.recurrence === "NONE") {
    const o = make(first);
    return overlaps(o) ? [o] : [];
  }

  const interval = Math.max(1, w.interval);
  const until = w.until ? DateTime.fromJSDate(w.until, { zone: w.timeZone }).endOf("day") : null;
  // An occurrence that starts up to one duration before `from` may still overlap it.
  const walkFrom = DateTime.max(first.startOf("day"), DateTime.fromJSDate(from, { zone: w.timeZone }).minus({ minutes: w.durationMinutes }).startOf("day"));
  const walkTo = DateTime.fromJSDate(to, { zone: w.timeZone }).endOf("day");
  const weekdays = w.weekdays.length ? w.weekdays : [first.weekday];
  const firstDay = first.startOf("day");
  const firstWeek = first.startOf("week");

  const out: Occurrence[] = [];
  let day = walkFrom;
  for (let i = 0; day <= walkTo && i < MAX_DAYS; i++, day = day.plus({ days: 1 })) {
    let match = false;
    if (w.recurrence === "DAILY") {
      match = Math.round(day.diff(firstDay, "days").days) % interval === 0;
    } else if (w.recurrence === "WEEKLY") {
      const weeks = Math.round(day.startOf("week").diff(firstWeek, "weeks").weeks);
      match = weeks % interval === 0 && weekdays.includes(day.weekday);
    } else if (w.recurrence === "MONTHLY") {
      const months = (day.year - first.year) * 12 + (day.month - first.month);
      // Months without that day (for example the 31st) are skipped.
      match = months % interval === 0 && day.day === first.day;
    } else {
      // Yearly: the same day of the same month; 29 February comes round in leap years only.
      match = (day.year - first.year) % interval === 0 && day.month === first.month && day.day === first.day;
    }
    if (!match) continue;
    const start = day.set({ hour: first.hour, minute: first.minute, second: 0, millisecond: 0 });
    if (start < first) continue;
    if (until && start > until) break;
    const o = make(start);
    if (overlaps(o)) out.push(o);
  }
  return out;
}

export type Conflicts = {
  /** Freeze windows the schedule overlaps (ignored for emergency changes). */
  freezes: { window: WindowDef; occurrence: Occurrence }[];
  /** True when maintenance windows apply to this change and the schedule fits none of them. */
  outsideMaintenance: boolean;
  maintenanceWindows: WindowDef[];
};

export function checkSchedule(
  change: { start: Date; end: Date; changeTypeId: string | null; isEmergency: boolean },
  windows: WindowDef[],
): Conflicts {
  const relevant = windows.filter((w) => appliesTo(w, change.changeTypeId));
  const freezes = change.isEmergency
    ? []
    : relevant
        .filter((w) => w.kind === "FREEZE")
        .flatMap((w) => occurrences(w, change.start, change.end).map((occurrence) => ({ window: w, occurrence })));
  const maintenanceWindows = relevant.filter((w) => w.kind === "MAINTENANCE");
  const inside = maintenanceWindows.some((w) => occurrences(w, change.start, change.end).some((o) => o.start <= change.start && o.end >= change.end));
  return { freezes, outsideMaintenance: maintenanceWindows.length > 0 && !inside, maintenanceWindows };
}
