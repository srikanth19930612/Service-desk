// Phase 194: reading the Attachments box of a record's new or edit form (pure): the files picked
// ("files") and the files ticked to remove ("removeFiles"), and the per-record cap. The checks that
// need the database and the save itself are in record-attachments.ts.

/** Files one record keeps at most (the reference's "Maximum attachment limit reached"). */
export const MAX_RECORD_FILES = 50;

/** The files picked in a form's drop box, empty ones (no file chosen) left out. */
export const formFiles = (formData: FormData) => formData.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);

/** The ids of the files ticked to remove on an edit form, without repeats or blanks, at most MAX_RECORD_FILES. */
export const formRemovals = (formData: FormData) => [...new Set(formData.getAll("removeFiles").map(String).filter(Boolean))].slice(0, MAX_RECORD_FILES);

/** The cap: what the record keeps once the ticked files go, plus the new ones. Null when it fits. */
export function fileCapProblem(kept: number, adding: number): string | null {
  const total = Math.max(0, kept) + adding;
  return total > MAX_RECORD_FILES ? `A record keeps at most ${MAX_RECORD_FILES} files; this one would have ${total}.` : null;
}
