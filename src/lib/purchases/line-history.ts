// Phase 276: a purchase order's lines are saved by replacing them all, so its history counts them as
// one "Lines" field, written as a short sentence before and after. Stored lines (decimals, nulls) and
// posted ones (numbers or text, empty or missing ids) are compared the same way, so saving an order
// again unchanged records nothing. Dates compare by the day the edit form shows. Pure.
import type { FieldChange } from "@/lib/requests/history";

type Num = number | string | { toString(): string } | null | undefined;

/** A line as stored or as posted: what the order form shows of it. */
export type LineValues = {
  productId?: string | null;
  serviceId?: string | null;
  description: string;
  quantity: Num;
  unitPrice: Num;
  partNumber?: string | null;
  taxRate?: Num;
  costCenterId?: string | null;
  glCodeId?: string | null;
};

const num = (v: Num) => (v === null || v === undefined || v === "" ? 0 : typeof v === "number" ? v : Number(v.toString()));
/** Amounts as the database keeps them (two decimals): a stored 10.00 is a posted 10 or "10", an empty tax rate is 0.00. */
const amount = (v: Num) => num(v).toFixed(2);
/** An optional id or text: empty, missing and null are all none. */
const opt = (v: string | null | undefined) => (v ?? "").trim() || null;

/** The line as compared: what a save would store for it. */
export function lineKey(l: LineValues) {
  return [opt(l.productId), opt(l.serviceId), l.description.trim(), num(l.quantity), amount(l.unitPrice), opt(l.partNumber), amount(l.taxRate), opt(l.costCenterId), opt(l.glCodeId)];
}

/** The same lines in the same order (a reordering is a change: the order prints them in that order). */
export function sameLines(a: LineValues[], b: LineValues[]) {
  return a.length === b.length && a.every((l, i) => JSON.stringify(lineKey(l)) === JSON.stringify(lineKey(b[i])));
}

// As the history keeps other text (requests/history.ts): long values are cut.
const SHORT_TEXT = 300;

/**
 * "2 × 27-inch monitor at 280.00; 1 × Cable at 5.00, tax 18%"; null without lines. Phase 277: cut
 * short, it ends with how many lines there are, so a line added or removed past the cut still shows.
 */
export function linesSummary(lines: LineValues[]): string | null {
  if (!lines.length) return null;
  const text = lines
    .map((l) => `${num(l.quantity)} × ${l.description.trim()} at ${amount(l.unitPrice)}${num(l.taxRate) ? `, tax ${num(l.taxRate)}%` : ""}`)
    .join("; ");
  return text.length > SHORT_TEXT ? `${text.slice(0, SHORT_TEXT)}… (${lines.length} lines)` : text;
}

// The line details the summary leaves out, by name.
const DETAILS: [string, (l: LineValues) => string | null][] = [
  ["product", (l) => opt(l.productId) ?? opt(l.serviceId)],
  ["part number", (l) => opt(l.partNumber)],
  ["cost centre", (l) => opt(l.costCenterId)],
  ["GL code", (l) => opt(l.glCodeId)],
];

/** What the summary says of a line: its quantity, description, price and tax. */
const shown = (l: LineValues) => JSON.stringify([num(l.quantity), l.description.trim(), amount(l.unitPrice), amount(l.taxRate)]);

// The most lines named one by one where the summary reads the same; the rest are counted.
const MOST_NAMED = 6;

/**
 * "line 1 cost centre, line 2 part number": the lines that changed where the summary reads the same
 * before and after, with the details the summary does not show by name. Phase 277: a long order's
 * summary is cut short, so a line whose quantity, description, price or tax changed past the cut is
 * named alone ("line 12").
 */
function hiddenChanges(before: LineValues[], after: LineValues[]) {
  const out: string[] = [];
  for (let i = 0; i < Math.min(before.length, after.length); i++) {
    const details = DETAILS.filter(([, of]) => of(before[i]) !== of(after[i])).map(([name]) => name);
    if (shown(before[i]) !== shown(after[i])) out.push(`line ${i + 1}`);
    else if (details.length) out.push(`line ${i + 1} ${details.join(" and ")}`);
  }
  return out.length > MOST_NAMED ? `${out.slice(0, MOST_NAMED).join(", ")} and ${out.length - MOST_NAMED} more` : out.join(", ");
}

/**
 * The history's "Lines" entry when the lines change; null when they are the same. When only details
 * the summary leaves out changed, the entry says which, so it never reads the same before and after.
 */
export function linesChange(before: LineValues[], after: LineValues[]): FieldChange | null {
  if (sameLines(before, after)) return null;
  const from = linesSummary(before);
  const to = linesSummary(after);
  if (from === to) return { field: "lines", label: "Lines", from, to: `${to} (changed: ${hiddenChanges(before, after) || "line details"})` };
  return { field: "lines", label: "Lines", from, to };
}

/**
 * Whether two dates fall on the same UTC day (no date on either side counts as the same). The order
 * form shows a date as its UTC day and posts it back as that day's midnight UTC, while an order made
 * elsewhere (Duplicate copies the dates as they are) can carry a time of day.
 */
export function sameDay(a: Date | null | undefined, b: Date | null | undefined) {
  const day = (d: Date | null | undefined) => (d && !Number.isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : null);
  return day(a) === day(b);
}
