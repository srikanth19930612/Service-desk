// The history keeps a changed date as its ISO text (`display` in requests/history.ts), next to free
// text such as a title or a note. Phase 276: only a value that is a whole date and time is read as
// one; text that merely begins like a date ("2026-11-20T10:00 call with vendor") stays text. Before,
// such text was read as a date, and formatting the invalid date threw, so the History tab broke.

const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/** The moment a history value names, or null when the value is not a whole valid date and time. */
export function historyDate(value: string | null | undefined): Date | null {
  if (!value || !DATE_TIME.test(value)) return null;
  const at = new Date(value);
  return Number.isNaN(at.getTime()) ? null : at;
}
