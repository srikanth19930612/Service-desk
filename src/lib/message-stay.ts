// Phase 359: how long a message that closes by itself stays, per the person's Accessibility option
// (My account). The root layout puts the choice on <html> as `data-messages`; the two places with
// such a message (the Activities board, a business view's map) ask here. Pure, and free of imports
// so the browser loads nothing extra for it.

/** What "Longer" gives a message, whatever its standard time. */
export const LONG_MESSAGE_MS = 20_000;

/**
 * The time a self-closing message stays, from the `data-messages` value: its own standard time
 * (no value), the longer time ("long"), or null when it stays until the person closes it ("stay").
 */
export function messageStayMs(setting: string | undefined, standardMs: number): number | null {
  if (setting === "stay") return null;
  return setting === "long" ? Math.max(LONG_MESSAGE_MS, standardMs) : standardMs;
}
