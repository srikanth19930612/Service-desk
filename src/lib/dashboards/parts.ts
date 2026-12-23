// Phase 406: the parts of a count by category (a donut's slices, a chart's bars). Pure: which
// parts a count has, in what order, and which of them a donut folds into "Other".

export type Part = { key: string; label: string; value: number };

/**
 * A count per record of a list (categories, say) as chart parts: the largest first, parts that
 * count nothing left out, and the records without one under the key "none", named `none`. A count
 * for an id that has no name any more reads "Unknown". Equal counts are in the order of their names.
 */
export function countedParts(counts: { id: string | null; count: number }[], names: ReadonlyMap<string, string>, none: string): Part[] {
  return counts
    .filter((c) => c.count > 0)
    .map((c) => ({ key: c.id ?? "none", label: c.id === null ? none : (names.get(c.id) ?? "Unknown"), value: c.count }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

/** The colours a donut has: seven parts of their own and "Other". */
export const DONUT_COLOURS = 8;

/**
 * What a donut draws. Up to eight parts are drawn as given. With more, the seven largest keep a
 * slice each (equal counts in the order given) and the rest share one slice, "Other" (key
 * "other"), which counts them all. `folded` lists the parts under "Other" that count something,
 * largest first: their counts add up to the "Other" slice.
 */
export function foldParts<T extends Part>(rows: readonly T[]): { shown: Part[]; folded: T[] } {
  if (rows.length <= DONUT_COLOURS) return { shown: [...rows], folded: [] };
  // Array.prototype.sort is stable: equal counts stay in the order given.
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  const rest = sorted.slice(DONUT_COLOURS - 1);
  return {
    shown: [...sorted.slice(0, DONUT_COLOURS - 1), { key: "other", label: "Other", value: rest.reduce((a, r) => a + r.value, 0) }],
    folded: rest.filter((r) => r.value > 0),
  };
}
