import { DateTime } from "luxon";
import { describe, expect, it } from "vitest";
import type { BusinessCalendar } from "./business-hours";
import { inReminderSlot, onOperationalDay, reminderDue, type ReminderRules } from "./approval-reminder-time";

// Phase 251: the reference's Approval Reminder Settings. 2026-11-16 is a Monday.
const ZONE = "Asia/Kolkata";
const at = (iso: string, zone = ZONE) => DateTime.fromISO(iso, { zone }).toJSDate();
const weekdays = (zone = ZONE, extra: Partial<BusinessCalendar> = {}): BusinessCalendar => ({
  timeZone: zone,
  is24x7: false,
  days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: weekday >= 1 && weekday <= 5, startMinute: 540, endMinute: 1080 })),
  holidays: [],
  ...extra,
});
const RULES: ReminderRules = { reminderDays: 3, reminderWaitDays: 1, reminderHour: 10, reminderMinute: 0 };
const due = (sentAt: Date, now: Date, cal = weekdays(), more: { remindedAt?: Date | null; reminderCount?: number; rules?: Partial<ReminderRules> } = {}) =>
  reminderDue({ sentAt, now, cal, remindedAt: more.remindedAt ?? null, reminderCount: more.reminderCount ?? 0, rules: { ...RULES, ...more.rules } });

describe("approval reminder timing", () => {
  it("waits more than the set operational days, and weekends do not count", () => {
    const friday = at("2026-11-20T16:00");
    // Friday 8 h + Monday 10 h: not yet a whole operational day.
    expect(due(friday, at("2026-11-23T10:05"))).toBe(false);
    // Saturday is no operational day at all.
    expect(due(at("2026-11-16T09:00"), at("2026-11-21T10:05"))).toBe(false);
    expect(due(friday, at("2026-11-24T10:05"))).toBe(true);
    // Two days to wait: Friday 8 h + Monday 24 h + Tuesday 10 h is not more than 48 h.
    expect(due(friday, at("2026-11-24T10:05"), weekdays(), { rules: { reminderWaitDays: 2 } })).toBe(false);
    expect(due(friday, at("2026-11-25T10:05"), weekdays(), { rules: { reminderWaitDays: 2 } })).toBe(true);
  });

  it("skips holidays and days an exception takes out", () => {
    const friday = at("2026-11-20T16:00");
    const holiday = weekdays(ZONE, { holidays: [{ date: "2026-11-24", recurring: false }] });
    expect(due(friday, at("2026-11-24T10:05"), holiday)).toBe(false);
    expect(due(friday, at("2026-11-25T10:05"), holiday)).toBe(true);
    const closed = weekdays(ZONE, { exceptions: [{ date: "2026-11-24", isWorkingDay: false, startMinute: 0, endMinute: 0 }] });
    expect(onOperationalDay(at("2026-11-24T10:05"), closed)).toBe(false);
    expect(due(friday, at("2026-11-24T10:05"), closed)).toBe(false);
  });

  it("counts every day on a 24x7 calendar, and on one with no working day at all", () => {
    const friday = at("2026-11-20T16:00");
    const always = weekdays(ZONE, { is24x7: true });
    expect(due(friday, at("2026-11-21T10:05"), always)).toBe(false); // 18 h
    expect(due(friday, at("2026-11-22T10:05"), always)).toBe(true); // Sunday, 42 h
    const never = weekdays(ZONE, { days: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, isWorkingDay: false, startMinute: 0, endMinute: 0 })) });
    expect(due(friday, at("2026-11-22T10:05"), never)).toBe(true);
  });

  it("goes only in the quarter hour of the set time, in the calendar's time zone", () => {
    expect(inReminderSlot(at("2026-11-24T10:00"), ZONE, 10, 0)).toBe(true);
    expect(inReminderSlot(at("2026-11-24T10:14"), ZONE, 10, 0)).toBe(true);
    expect(inReminderSlot(at("2026-11-24T10:15"), ZONE, 10, 0)).toBe(false);
    expect(inReminderSlot(at("2026-11-24T09:59"), ZONE, 10, 0)).toBe(false);
    expect(inReminderSlot(at("2026-11-24T10:59"), ZONE, 10, 45)).toBe(true);
    expect(inReminderSlot(at("2026-11-24T11:00"), ZONE, 10, 45)).toBe(false);
    const monday = at("2026-11-16T09:00");
    expect(due(monday, at("2026-11-24T10:20"))).toBe(false);
    expect(due(monday, at("2026-11-24T10:20"), weekdays(), { rules: { reminderMinute: 15 } })).toBe(true);
    // 10:05 in Kolkata is early morning in London: a London site is not reminded then, but at its own 10:05.
    const london = weekdays("Europe/London");
    expect(due(monday, at("2026-11-24T10:05"), london)).toBe(false);
    expect(due(monday, at("2026-11-24T10:05", "Europe/London"), london)).toBe(true);
  });

  it("reminds once a day, at most the set number of times, and not at all when switched off", () => {
    const monday = at("2026-11-16T09:00");
    const now = at("2026-11-24T10:05");
    expect(due(monday, now, weekdays(), { remindedAt: at("2026-11-23T10:05"), reminderCount: 1 })).toBe(true);
    expect(due(monday, now, weekdays(), { remindedAt: at("2026-11-24T08:00"), reminderCount: 1 })).toBe(false);
    expect(due(monday, now, weekdays(), { remindedAt: at("2026-11-23T10:05"), reminderCount: 3 })).toBe(false);
    expect(due(monday, now, weekdays(), { rules: { reminderDays: 0 } })).toBe(false);
  });
});
