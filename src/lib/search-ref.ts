// Record references in a search query ("INC-42", "ch 3", "#17", "42"). Pure.

/**
 * A record number in the query: "42", "#42", or a reference such as "INC-42", "ch 3", "SOL-5".
 * Returns the number and the letters before it (to prefer the matching module).
 */
export function parseReference(q: string): { number: number; prefix: string } | null {
  const m = /^#?\s*([a-z]{1,6})?[\s#-]*(\d{1,9})$/i.exec(q.trim());
  if (!m) return null;
  const number = Number(m[2]);
  return Number.isSafeInteger(number) && number > 0 ? { number, prefix: (m[1] ?? "").toUpperCase() } : null;
}

/** True when a reference prefix fits a module's configured prefix ("INC-" matches "inc"); no prefix fits all. */
export const prefixFits = (prefix: string, configured: string) => !prefix || configured.replace(/[^a-z]/gi, "").toUpperCase() === prefix;
