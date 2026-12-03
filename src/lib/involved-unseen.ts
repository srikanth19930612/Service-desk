// Phase 312: the edit forms' "Assets involved" and "CIs involved" offer only what the person may see,
// and the save keeps the record's other links (Phase 278). This counts those, for the note beside the
// pickers. Pure.

/** How many of the record's links its choices do not hold (outside the person's access). */
export function unseenLinks(linked: readonly string[], options: readonly { value: string }[]): number {
  const offered = new Set(options.map((o) => o.value));
  return new Set(linked.filter((id) => !offered.has(id))).size;
}
