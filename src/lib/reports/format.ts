// How report results look (the reference's Report settings): dates in a chosen pattern, a text
// for empty values, column widths. Pure, so it is unit tested.
import { DateTime } from "luxon";

/**
 * A date pattern in the reference's symbols (Java style: d M y h H m s E a z, quoted literals)
 * as a luxon format. Java's E is a day name where luxon's is a number, and z is a zone name,
 * so those are rewritten; any other letter is refused rather than rendered as nonsense.
 */
export function toLuxonFormat(pattern: string): { ok: true; format: string } | { ok: false; error: string } {
  if (!pattern.trim()) return { ok: false, error: "Enter a date format." };
  let out = "";
  for (let i = 0; i < pattern.length; ) {
    const ch = pattern[i];
    if (ch === "'") {
      // A quoted literal, '' being a quote.
      const end = pattern.indexOf("'", i + 1);
      if (end < 0) return { ok: false, error: "Close the quoted text with '." };
      out += end === i + 1 ? "''" : pattern.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    if (!/[A-Za-z]/.test(ch)) {
      out += ch;
      i++;
      continue;
    }
    let n = 1;
    while (pattern[i + n] === ch) n++;
    const run = ch.repeat(n);
    i += n;
    if (ch === "d" && n <= 2) out += run;
    else if (ch === "M" && n <= 4) out += run;
    else if (ch === "y" && n !== 3 && n <= 4) out += run;
    else if ((ch === "h" || ch === "H" || ch === "m" || ch === "s") && n <= 2) out += run;
    else if (ch === "E") out += n >= 4 ? "EEEE" : "EEE";
    else if (ch === "a") out += "a";
    else if (ch === "z") out += n >= 4 ? "ZZZZZ" : "ZZZZ";
    else return { ok: false, error: `"${run}" is not a date format symbol. Put words in single quotes.` };
  }
  return { ok: true, format: out };
}

/** A date in a pattern (already checked when saved; a bad one falls back to the ISO form). */
export function formatReportDate(d: Date, pattern: string, zone: string) {
  const f = toLuxonFormat(pattern);
  const dt = DateTime.fromJSDate(d, { zone });
  return f.ok ? dt.toFormat(f.format) : dt.toISO()!;
}

export type ReportLook = {
  dateFormat: string;
  groupDateFormat: string;
  emptyValue: string;
  zone: string;
};

/** One tabular cell as text: dates in the report's format, empty values replaced. */
export function cellText(v: string | number | Date | null, look: ReportLook) {
  if (v === null || v === "") return look.emptyValue || "—";
  if (v instanceof Date) return formatReportDate(v, look.dateFormat, look.zone);
  return typeof v === "number" ? v.toLocaleString("en-IN") : v;
}

export type ColumnKind = "smallText" | "largeText" | "date" | "number";

/** A column's width class: long text where the column says so, else from its first value. */
export function columnKind(long: boolean | undefined, values: (string | number | Date | null)[]): ColumnKind {
  if (long) return "largeText";
  const first = values.find((v) => v !== null && v !== "");
  return first instanceof Date ? "date" : typeof first === "number" ? "number" : "smallText";
}
