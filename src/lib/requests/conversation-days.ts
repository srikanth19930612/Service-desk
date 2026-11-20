// Phase 241: the reference's day pills in a request's conversation. Its messages sit under a pill
// for their day ("Today" was the one seen); the description keeps its own "Description" pill. Days
// are the reader's: their time zone, and their date format for days before yesterday. Pure.

import { DateTime } from "luxon";
import type { DateTimeFormat } from "@/lib/date-format";
import { formatDate } from "@/lib/time";

/** The calendar day of a moment in a zone, as yyyy-MM-dd. */
export const dayKey = (at: Date, zone: string): string => DateTime.fromJSDate(at, { zone }).toISODate()!;

/** The pill over one day's messages: Today, Yesterday, else the date in the reader's format. */
export function dayLabel(at: Date, now: Date, zone: string, pattern?: DateTimeFormat): string {
  const day = DateTime.fromJSDate(at, { zone }).startOf("day");
  const today = DateTime.fromJSDate(now, { zone }).startOf("day");
  // Rounded, so a day of 23 or 25 hours (summer time) still counts as one.
  const back = Math.round(today.diff(day, "days").days);
  if (back === 0) return "Today";
  if (back === 1) return "Yesterday";
  return formatDate(at, zone, pattern);
}

export type ConversationDayGroup<T> = { key: string; label: string; items: T[] };

/**
 * Messages already in conversation order (either way), cut into runs of one day each. The runs keep
 * the messages' order, so newest first gives the latest day first.
 */
export function byDay<T extends { at: Date }>(items: readonly T[], zone: string, now: Date, pattern?: DateTimeFormat): ConversationDayGroup<T>[] {
  const days: ConversationDayGroup<T>[] = [];
  for (const item of items) {
    const key = dayKey(item.at, zone);
    const last = days.at(-1);
    if (last?.key === key) last.items.push(item);
    else days.push({ key, label: dayLabel(item.at, now, zone, pattern), items: [item] });
  }
  return days;
}
