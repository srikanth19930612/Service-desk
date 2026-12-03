// Phase 315: a change's or release's downtime offers the record's CIs, and also keeps offering the CIs
// it already covers that are no longer the record's (unlinked since) or are in the trash, marked so,
// as the CI page's own downtime form keeps its CIs. Unticking one removes it; the save no longer drops
// it unasked.

export type DowntimeCiChoice = { id: string; name: string; note: string | null };
type Named = { id: string; name: string };

/** Why a CI the downtime covers is not among the record's, or null when it is. */
export function heldCiNote(ci: Named & { isDeleted: boolean }, recordCiIds: ReadonlySet<string>, kind: "change" | "release"): string | null {
  if (ci.isDeleted) return "in the trash";
  return recordCiIds.has(ci.id) ? null : `no longer this ${kind}'s`;
}

/**
 * The choices for "CIs involved": the record's live CIs, then the downtime's other CIs (marked), each
 * once, by name.
 */
export function downtimeCiChoices(recordCis: readonly Named[], held: readonly (Named & { isDeleted: boolean })[], kind: "change" | "release"): DowntimeCiChoice[] {
  const ids = new Set(recordCis.map((c) => c.id));
  const extra = new Map<string, DowntimeCiChoice>();
  for (const ci of held) {
    const note = heldCiNote(ci, ids, kind);
    if (note && !extra.has(ci.id)) extra.set(ci.id, { id: ci.id, name: ci.name, note });
  }
  const byName = (a: Named, b: Named) => a.name.localeCompare(b.name);
  return [...recordCis.map((c) => ({ id: c.id, name: c.name, note: null })), ...[...extra.values()].sort(byName)];
}

/** A choice as the select and the downtime's row show it. */
export const ciChoiceLabel = (c: { name: string; note: string | null }) => (c.note ? `${c.name} (${c.note})` : c.name);
