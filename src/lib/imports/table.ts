// Phase 460: a CSV or Excel file as rows by field, for the imports that take a spreadsheet as people
// keep it: the headings may be on any of the first lines, may be named in more than one way, and
// the workbook may have other sheets. Pure.
import { CsvError, parseCsv } from "@/lib/assets/csv";
import { looksLikeOldExcel, looksLikeZip, readXlsx } from "@/lib/xlsx-read";

/** Each field with the headings it is known by, as `headingKey` writes them; the first one found is read. */
export type Columns = Record<string, readonly string[]>;
export type ImportTable<F extends string> = {
  rows: { line: number; cells: Record<F, string> }[];
  /** The fields the file has a column for. */
  has: Set<F>;
  /** The sheet read, of a workbook. */
  sheet: string | null;
  /** The headings nothing was read from, as they are written. */
  unread: string[];
};

/** How many of the first filled lines are looked at for the headings. */
const HEADING_LINES = 15;

/** "AMC Start Date" and "amc_start_date" are the same heading. */
export const headingKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

type Line = { line: number; cells: string[] };

/** The text of a CSV: UTF-8, or what Excel on Windows writes when it is not. */
function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Which line of a sheet holds the headings: the one that names the most fields. */
function findHeadings<F extends string>(lines: Line[], columns: Columns, needs: readonly (readonly F[])[]) {
  let best: { at: number; index: Map<F, number>; score: number } | null = null;
  for (let at = 0; at < Math.min(lines.length, HEADING_LINES); at++) {
    const keys = lines[at].cells.map(headingKey);
    const index = new Map<F, number>();
    const used = new Set<number>();
    for (const [field, names] of Object.entries(columns)) {
      for (const name of names) {
        const i = keys.findIndex((k, n) => k === name && !used.has(n));
        if (i < 0) continue;
        index.set(field as F, i);
        used.add(i);
        break;
      }
    }
    if (!needs.every((any) => any.some((f) => index.has(f)))) continue;
    if (!best || index.size > best.score) best = { at, index, score: index.size };
  }
  return best;
}

/**
 * Reads the file. `needs` lists what it must have, each as fields of which one is enough. Of a
 * workbook the sheet that names the most fields (two at least, when there are several sheets) is
 * read, and of two alike the longer one.
 * Throws a CsvError (or XlsxError) that can be shown to the person.
 */
export function readImportTable<F extends string>(source: string | Uint8Array, columns: Record<F, readonly string[]>, needs: readonly (readonly F[])[], labels: Partial<Record<F, string>>, maxRows: number): ImportTable<F> {
  const isExcel = typeof source !== "string" && (looksLikeZip(source) || looksLikeOldExcel(source));
  const sheets = isExcel
    ? readXlsx(source, maxRows + HEADING_LINES)
        .filter((s) => !s.hidden)
        .map((s) => ({ name: s.name as string | null, lines: s.rows }))
    : [{ name: null, lines: parseCsv(typeof source === "string" ? source : decode(source), maxRows + HEADING_LINES).map((cells, i) => ({ line: i + 1, cells: cells.map((c) => c.trim()) })) }];
  if (!sheets.some((s) => s.lines.length)) throw new CsvError("The file has no rows.");

  const several = sheets.filter((s) => s.lines.length).length > 1;
  let chosen: { name: string | null; lines: Line[]; head: NonNullable<ReturnType<typeof findHeadings<F>>> } | null = null;
  for (const s of sheets) {
    const head = findHeadings<F>(s.lines, columns, needs);
    // One heading alone may be chance: an invoice list has a Client column too.
    if (head && several && head.score < 2) continue;
    if (head && (!chosen || head.score > chosen.head.score || (head.score === chosen.head.score && s.lines.length > chosen.lines.length))) chosen = { ...s, head };
  }
  // "Customer Name" is the company in one spreadsheet and the person to call in the next: a guess would make customers out of people.
  if (!chosen?.head.index.has("customer" as F)) {
    const near = chosen ? [chosen.lines[chosen.head.at]] : sheets.flatMap((s) => s.lines.slice(0, HEADING_LINES));
    const unsure = near.flatMap((l) => l.cells).find((c) => headingKey(c) === "customername");
    if (unsure) throw new CsvError(`The column "${unsure}" can be read in two ways. Name it "Customer" if it holds the company, or "Contact name" if it holds a person, and try again.`);
  }
  if (!chosen) {
    const wanted = needs.map((any) => any.map((f) => `"${labels[f] ?? f}"`).join(" or ")).join(", ");
    throw new CsvError(`${isExcel ? "No sheet of the workbook" : "The file does not"} ${isExcel ? "has" : "have"} the columns needed: ${wanted}.${isExcel ? " Hidden sheets are not read." : ""}`);
  }
  const { head, lines } = chosen;
  const heading = lines[head.at].cells;

  const used = new Set(head.index.values());
  const fields = Object.keys(columns) as F[];
  const rows = lines
    .slice(head.at + 1)
    .map(({ line, cells }) => ({ line, cells: Object.fromEntries(fields.map((f) => [f, (cells[head.index.get(f) ?? -1] ?? "").trim()])) as Record<F, string> }))
    .filter((r) => fields.some((f) => r.cells[f]));
  if (rows.length > maxRows) throw new CsvError(`The file has more than ${maxRows} rows. Split it and import the parts.`);
  return { rows, has: new Set(head.index.keys()), sheet: chosen.name, unread: heading.filter((h, i) => h && !used.has(i)) };
}

/** Months as people write them in a date, by their first three letters. */
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/**
 * A day as UTC midnight, the way a contract's term is kept: 2027-04-01, 01-04-2027, 1/4/2027 (the
 * day first, as in India) or 1 Apr 2027. A time after it is ignored. Null when it is not a day.
 */
export function readDay(text: string): Date | null {
  const v = text.trim().replace(/[ T]\d{1,2}:\d{2}(:\d{2})?$/, "");
  let y: number, m: number, d: number;
  let x: RegExpExecArray | null;
  if ((x = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(v))) [y, m, d] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v))) [d, m, y] = [Number(x[1]), Number(x[2]), Number(x[3])];
  else if ((x = /^(\d{1,2})(?:st|nd|rd|th)?[-/. ]+([A-Za-z]{3,9})[-/., ]+(\d{4}|\d{2})$/.exec(v))) {
    const month = MONTHS.indexOf(x[2].slice(0, 3).toLowerCase());
    if (month < 0) return null;
    [d, m, y] = [Number(x[1]), month + 1, x[3].length === 2 ? 2000 + Number(x[3]) : Number(x[3])];
  } else return null;
  const at = new Date(Date.UTC(y, m - 1, d));
  return y >= 1990 && y <= 2100 && at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at : null;
}

/** An amount: 1,25,000.50 or Rs. 125000. Null when it is not one. */
export function readAmount(text: string): number | null {
  const v = text.replace(/^(?:rs\.?|inr|₹)\s*/i, "").replace(/[,\s]/g, "").replace(/\/-$/, "");
  return /^\d{1,12}(\.\d+)?$/.test(v) ? Math.round(Number(v) * 100) / 100 : null;
}
