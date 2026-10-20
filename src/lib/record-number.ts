// Record numbers typed by people: in an address (/portal/requests/42) or a search ("INC-42").
// The database keeps them in 32-bit integer columns, so a longer number is not one of ours and
// must not reach a query, where it would fail instead of matching nothing.

/** The largest number a record can have. */
export const MAX_RECORD_NUMBER = 2_147_483_647;

/** The record number in `raw` ("42", or "INC-42" with any letter prefix), or null when it is not one. */
export function recordNumber(raw: unknown): number | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/^[A-Za-z]+-/, "");
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  return n > 0 && n <= MAX_RECORD_NUMBER ? n : null;
}

/** The number at the end of `text` ("INC-12", "PB-3", "#12", "12"), or null when there is none the database can hold. */
export function trailingRecordNumber(text: unknown): number | null {
  if (typeof text !== "string") return null;
  const m = text.trim().match(/(\d+)$/);
  return m ? recordNumber(m[1]) : null;
}

/** Only the digits of `text` as a record number ("CH 1,234" -> 1234), or null. */
export function digitsRecordNumber(text: unknown): number | null {
  return typeof text === "string" ? recordNumber(text.replace(/\D/g, "")) : null;
}

/** The largest list page an address may ask for; beyond it the database offset would overflow. */
export const MAX_PAGE = 100_000;

/** A list page from an address ("?page=3"): a whole number from 1 to MAX_PAGE, else 1. */
export function pageNumber(raw: unknown): number {
  const n = Math.floor(Number(typeof raw === "string" ? raw : ""));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_PAGE) : 1;
}
