// Phase 284: settings forms list only active choices (templates, statuses, custom actions, people),
// and saving them replaced the stored list with the boxes ticked. A choice switched off after it was
// ticked had no box, so the next save dropped it, and where "none ticked" means "all" (the statuses
// archived, the on-hold statuses a reply moves on from) that widened the setting. The forms now list
// the choices already made alongside the active ones, marked when switched off, so they stay ticked
// until someone unticks them. Pure.

/** A `where` listing what is offered now, and what is already chosen. */
export function listedOrChosen<W extends object>(listed: W, chosen: readonly string[]): W | { OR: [W, { id: { in: string[] } }] } {
  return chosen.length ? { OR: [listed, { id: { in: [...chosen] } }] } : listed;
}

/** A choice's label, saying so when it is switched off. */
export function choiceLabel(name: string, isActive: boolean | null | undefined): string {
  return isActive === false ? `${name} (inactive)` : name;
}
