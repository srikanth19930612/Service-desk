// A calendar day as additional date fields keep it: yyyy-mm-dd, a real date (not 2026-02-30).
// Phase 264: the field parser and both condition languages (request conditions and custom views)
// use the same check. Such days compare correctly as text, which the database filters rely on.

export const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Whether `v` is a real calendar day written yyyy-mm-dd. A month or day out of range (2026-13-01,
 * 2026-05-32) makes no date at all, which must be refused before it is formatted (formatting an
 * invalid date throws); a day past its month's end (2026-02-30) rolls over, which the format check catches.
 */
export function isCalendarDay(v: unknown): v is string {
  if (typeof v !== "string" || !DAY_PATTERN.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

/** The bounds a stored day lies within: an emptied value ("") sorts below, letters above. */
export const DAY_FLOOR = "0000-01-01";
export const DAY_CEIL = "9999-12-31";
