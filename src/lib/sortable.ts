// Reordering the rows of a designer table (drag and drop or the arrow keys): pure, so the
// table component and the tests share it. The first `locked` rows never move and nothing
// goes above them.

/** The order with `key` moved to index `to` (kept below the locked rows and within the list). */
export function moveTo(order: readonly string[], key: string, to: number, locked = 0): string[] {
  const from = order.indexOf(key);
  if (from < locked) return [...order];
  const rest = order.filter((k) => k !== key);
  const at = Math.min(Math.max(to, locked), rest.length);
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}

/**
 * The row a moved row takes its section and column from: the one now above it, or below it
 * when it went to the top of the movable rows. Null when it is alone.
 */
export function neighbourOf(order: readonly string[], key: string, locked = 0): string | null {
  const at = order.indexOf(key);
  if (at > locked) return order[at - 1];
  return order[at + 1] ?? null;
}
