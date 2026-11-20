// Phase 250: the reference's "Request ID Starts With" (Advanced Portal Settings > Request ID Settings):
// the number the next request gets. It only moves forward, never below the next number nor to one
// already used, so no two requests ever share a number. Pure: the rules.

/** The highest request number the column holds (a 32-bit integer). */
export const MAX_REQUEST_NUMBER = 2_147_483_647;

/** The number the sequence gives next, from its state (last_value, is_called). */
export const nextFromSequence = (lastValue: bigint | number, isCalled: boolean) => Number(lastValue) + (isCalled ? 1 : 0);

/** The lowest number the next request may be given: past every used number, and not behind the sequence. */
export const lowestNext = (next: number, highestUsed: number) => Math.max(next, highestUsed + 1);

/** Why a number cannot be the next one, or null when it can. */
export function nextNumberError(raw: string, next: number, highestUsed: number): string | null {
  const v = raw.trim();
  if (!/^\d+$/.test(v)) return "Enter a whole number.";
  const n = Number(v);
  const lowest = lowestNext(next, highestUsed);
  if (n < lowest) return `Choose ${lowest} or higher: numbers only move forward, so none is used twice.`;
  if (n > MAX_REQUEST_NUMBER) return `Choose a number up to ${MAX_REQUEST_NUMBER}.`;
  return null;
}
