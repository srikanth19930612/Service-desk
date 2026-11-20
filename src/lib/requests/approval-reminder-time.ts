// Phase 251: the reference's Approval Reminder Settings: "Notify approvers for 3 operational days
// consecutively when action is not taken for more than N operational days at H Hr : M Min".
// Pure: whether one pending approval is reminded in this run. No database access.
import { DateTime } from "luxon";
import { businessMinutesBetween, type BusinessCalendar, type ClockOptions } from "./business-hours";

/** The minutes the reference offers for the reminder time (the worker runs every 15 minutes). */
export const REMINDER_MINUTES = [0, 15, 30, 45] as const;

/** Wait before the first reminder: more than this many operational days without action. */
export const REMINDER_WAIT_DAYS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** Once a day: a second reminder needs this long since the last one. */
const ONCE_A_DAY_MS = 20 * 60 * 60_000;

/** Every hour of a working day counts; days that are not worked, and holidays, do not. */
const OPERATIONAL_DAYS: ClockOptions = { ignoreOperationalHours: true, includeWeekends: false, includeHolidays: false };

/**
 * The day rules for a calendar. One with no working day at all would never remind, so then every
 * day counts (as business hours count around the clock for a calendar with no working time).
 */
const dayRules = (cal: BusinessCalendar): ClockOptions => (cal.is24x7 || cal.days.some((d) => d.isWorkingDay) ? OPERATIONAL_DAYS : { ignoreOperationalHours: true });

/** True when `now` falls in the quarter hour that starts at hour:minute in `zone`. */
export function inReminderSlot(now: Date, zone: string, hour: number, minute: number) {
  const t = DateTime.fromJSDate(now, { zone });
  return t.hour === hour && t.minute >= minute && t.minute < minute + 15;
}

/** Operational-day time from `from` to `now`, in minutes: whole operational days count, others not. */
export const operationalMinutesSince = (from: Date, now: Date, cal: BusinessCalendar) => businessMinutesBetween(from, now, cal, dayRules(cal));

/** True when `now` is on an operational day of the calendar (in its time zone). */
export function onOperationalDay(now: Date, cal: BusinessCalendar) {
  const day = DateTime.fromJSDate(now, { zone: cal.timeZone }).startOf("day");
  return businessMinutesBetween(day.toJSDate(), day.plus({ days: 1 }).toJSDate(), cal, dayRules(cal)) > 0;
}

export type ReminderRules = {
  /** Reminders at most, one an operational day (0: no reminders). */
  reminderDays: number;
  /** More than this many operational days without action before the first one. */
  reminderWaitDays: number;
  reminderHour: number;
  reminderMinute: number;
};

export type ReminderInput = {
  /** When the approver was asked: the approval's stage became active. */
  sentAt: Date;
  remindedAt: Date | null;
  reminderCount: number;
  now: Date;
  /** The request site's calendar: its working days, holidays and time zone. */
  cal: BusinessCalendar;
  rules: ReminderRules;
};

/** Whether the approval is reminded now. */
export function reminderDue({ sentAt, remindedAt, reminderCount, now, cal, rules }: ReminderInput) {
  if (!rules.reminderDays || reminderCount >= rules.reminderDays) return false;
  if (!inReminderSlot(now, cal.timeZone, rules.reminderHour, rules.reminderMinute)) return false;
  if (!onOperationalDay(now, cal)) return false;
  if (remindedAt && now.getTime() - remindedAt.getTime() < ONCE_A_DAY_MS) return false;
  return operationalMinutesSince(sentAt, now, cal) > rules.reminderWaitDays * 1440;
}
