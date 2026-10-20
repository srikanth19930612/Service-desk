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
