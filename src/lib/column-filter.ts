// Phase 409: a board column carried into a list's address ("See all N in the list" on the problem
// and change boards): the problem list's `status`, the change list's `stage`. Pure.

/** The column in an address when it is one of the board's own; anything else reads as no filter. */
export function columnFilterOf<T extends string>(values: readonly T[], raw: unknown): T | null {
  return typeof raw === "string" && (values as readonly string[]).includes(raw) ? (raw as T) : null;
}
