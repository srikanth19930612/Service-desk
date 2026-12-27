// Writing CSV safely: quoting, and neutralising cells a spreadsheet would run as formulas.
import { DateTime } from "luxon";

export const csvCell = (v: unknown) => {
  let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  // A semicolon too: where a spreadsheet splits on it, the piece after one could start a formula.
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Phase 507: a moment as spreadsheets read it as a date and time ("2026-12-27 09:00"), in the person's zone, as on the screen. */
export const csvMoment = (d: Date | null | undefined, zone: string) => (d ? DateTime.fromJSDate(d, { zone }).toFormat("yyyy-LL-dd HH:mm") : "");

export const csvLine = (cells: unknown[]) => cells.map(csvCell).join(",");
