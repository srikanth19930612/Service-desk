// The history keeps a changed date as its ISO text (`display` in requests/history.ts), next to free
// text such as a title or a note. Phase 276: only a value that is a whole date and time is read as
// one; text that merely begins like a date ("2026-11-20T10:00 call with vendor") stays text. Before,
// such text was read as a date, and formatting the invalid date threw, so the History tab broke.
//
// Phase 332: some fields hold a day, not a moment. Their forms post the day typed as that day's
// midnight UTC, so read in the viewer's zone it showed a time ("14 Jan 2027, 5:30 am") and, west of
// UTC, the day before. Such a value now reads as the day itself.
import { formatDate, formatDateTime } from "@/lib/time";

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/** The moment a history value names, or null when the value is not a whole valid date and time. */
export function historyDate(value: string | null | undefined): Date | null {
  if (!value || !DATE_TIME.test(value)) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}

/**
 * Phase 332: the fields that hold a day, by the record type their history is kept under. Each form
 * posts the day typed as midnight UTC (a date box read with `z.coerce.date()` or `…T00:00:00Z`).
 * Problems, changes, releases and requests have none: their dates are moments.
 */
export const DAY_FIELDS: Readonly<Record<string, readonly string[]>> = {
  Asset: ["purchaseDate", "warrantyExpiry"],
  SoftwareLicense: ["purchaseDate", "expiresAt"],
  Contract: ["startDate", "endDate"],
  Project: ["startDate", "endDate", "projectedEnd"],
  ProjectMilestone: ["startDate", "dueDate", "actualStart", "actualEnd", "projectedEnd"],
  PurchaseOrder: ["requiredBy", "expectedAt"],
};

/** Whether the record type's history keeps this field as a day. */
export const isDayField = (entity: string | null | undefined, field: string | null | undefined) =>
  !!entity && !!field && (DAY_FIELDS[entity]?.includes(field) ?? false);

/** Midnight UTC exactly: how a day typed in a date box is kept. */
export const isUtcMidnight = (at: Date) => at.getTime() % 86_400_000 === 0;

/**
 * A history value that is a date, as the History and the edit pages' refusals write it; null when
 * it is not one (the caller shows the text). A day field kept at midnight UTC is that day ("14 Jan
 * 2027"), in no zone. Anything else is a moment, shown with its time in the viewer's zone, such as
 * a milestone's actual end stamped by its close (Phase 330) or an order's date copied with a time.
 */
export function historyDateText(value: string | null | undefined, dayField: boolean, timeZone?: string): string | null {
  const at = historyDate(value);
  if (!at) return null;
  return dayField && isUtcMidnight(at) ? formatDate(at, "UTC") : formatDateTime(at, timeZone);
}

/**
 * Phase 332: a day kept as midnight UTC (from a date box) as that day, in the desk's date format.
 * Phase 394: a moment in the same field (an end stamped by a close) is the day it was for the viewer.
 */
export const dayText = (d: Date | null | undefined) => (d ? (isUtcMidnight(d) ? formatDate(d, "UTC") : formatDate(d)) : "—");
