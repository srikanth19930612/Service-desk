// Phase 513: when an automation that sends a list is due. Pure; times are the desk's own.
import { DateTime } from "luxon";
import { isWithinBusinessHours, type BusinessCalendar } from "@/lib/requests/business-hours";
import type { Params } from "./catalogue";

/** A day the desk works, by its calendar: some minute of it is a working one. */
function worked(day: DateTime, cal: BusinessCalendar): boolean {
  if (cal.is24x7) return true;
  for (let m = 0; m < 1440; m += 30) if (isWithinBusinessHours(day.startOf("day").plus({ minutes: m }).toJSDate(), cal)) return true;
  return false;
}

/** Whether the list goes out on this day: a chosen weekday, working days only, or every day. */
function goes(day: DateTime, params: Params, cal: BusinessCalendar): boolean {
  if (typeof params.weekday === "string") return day.weekday % 7 === Number(params.weekday);
  return params.on === "work" ? worked(day, cal) : true;
}

function slot(from: Date, params: Params, cal: BusinessCalendar, step: 1 | -1): Date | null {
  const [hour, minute] = String(params.time ?? "09:00").split(":").map(Number);
  const start = DateTime.fromJSDate(from, { zone: cal.timeZone });
  for (let i = 0; i <= 31; i++) {
    const at = start.plus({ days: i * step }).set({ hour, minute, second: 0, millisecond: 0 });
    const fits = step === 1 ? at.toMillis() > from.getTime() : at.toMillis() <= from.getTime();
    if (fits && goes(at, params, cal)) return at.toJSDate();
  }
  return null;
}

/** The last time it should have gone out, up to now. */
export const lastSlot = (now: Date, params: Params, cal: BusinessCalendar) => slot(now, params, cal, -1);
/** The next time it goes out. */
export const nextSlot = (now: Date, params: Params, cal: BusinessCalendar) => slot(now, params, cal, 1);

/** Due when a time has passed since it last looked, or since it was switched on. */
export function isDue(now: Date, params: Params, cal: BusinessCalendar, since: Date | null): boolean {
  const last = lastSlot(now, params, cal);
  return Boolean(last && since && last > since);
}
