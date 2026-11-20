// Phase 277: the order form's line rows. The form drew a fixed eight rows and its action read eight,
// while a save replaces all of an order's lines: an order with more lines (restocking raises one line
// per consumable, Duplicate copies them all) lost every line after the eighth the first time someone
// edited it. The form now draws a row for every line with empty rows after them, more can be added,
// and the action reads every row posted. Pure: shared by the form (in the browser) and its action.

/** The rows a new order's form starts with. */
export const PURCHASE_LINE_ROWS = 8;

/** The most lines an order holds. */
export const PURCHASE_MAX_LINES = 100;

/** Empty rows the form keeps after an order's last line. */
export const SPARE_LINE_ROWS = 2;

/** What the form says, and a save answers, at the most lines an order holds. */
export const MAX_LINES_MESSAGE = `An order holds up to ${PURCHASE_MAX_LINES} lines.`;

/**
 * The rows the form draws for an order with `stored` lines: the usual rows, or every line and a few
 * empty rows after them, up to the most an order holds. Never fewer than the lines stored, whatever
 * their number: a line without a row is a line deleted on save.
 */
export function lineRowsFor(stored: number): number {
  const wanted = Math.max(PURCHASE_LINE_ROWS, stored + SPARE_LINE_ROWS);
  return Math.max(stored, Math.min(PURCHASE_MAX_LINES, wanted));
}

/**
 * Posted by a form that drew a row for every line. A page without it (drawn before Phase 277, with
 * eight rows) is held to the row count even when the person saves anyway.
 */
export const ROWS_DRAWN_FIELD = "lineRowsDrawn";

/** The parts of a line row's field names: `line_desc_0`, `line_qty_11` (as the form writes them: no leading zeros). */
const ROW_FIELD = /^line_(?:product|desc|part|qty|price|tax|cc|gl)_(0|[1-9]\d{0,3})$/;

/** The rows a posted order form holds, by number and in order, read from its field names. */
export function postedLineRows(names: Iterable<string>): number[] {
  const rows = new Set<number>();
  for (const name of names) {
    const match = ROW_FIELD.exec(name);
    if (match) rows.add(Number(match[1]));
  }
  return [...rows].sort((a, b) => a - b);
}
