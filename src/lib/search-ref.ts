// Record references in a search query ("INC-42", "ch 3", "#17", "42"). Pure.
import { recordNumber } from "@/lib/record-number";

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

/**
 * Phase 405: the number a query names for a module with this prefix: "CHM-3", "chm 3", "#3" and
 * "3" fit "CHM-"; "RQM-3" does not, and neither do words.
 */
export function referenceNumberFor(q: string, configured: string): number | null {
  const ref = parseReference(q);
  return ref && prefixFits(ref.prefix, configured) ? ref.number : null;
}

/**
 * Phase 405: the record number a list's own search box means. "42" and "INC-42" as before
 * (recordNumber), "#42" as the global search reads it, and letters without a hyphen ("inc 42")
 * only when they fit one of the module's prefixes: any other word before a number ("floor 3")
 * stays ordinary text.
 */
export function listSearchNumber(q: string, prefixes: string[] = []): number | null {
  const plain = recordNumber(q);
  if (plain) return plain;
  const ref = parseReference(q);
  if (!ref) return null;
  if (!ref.prefix) return ref.number;
  return prefixes.some((p) => prefixFits(ref.prefix, p)) ? ref.number : null;
}
