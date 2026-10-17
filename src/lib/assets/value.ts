// Straight-line book value. Pure, so it is unit tested directly.

/**
 * Value after `asOf`, losing (cost - salvage) evenly over the useful life in whole months.
 * Returns null when cost, purchase date or useful life is missing.
 */
export function bookValue(
  a: { purchaseCost: number | null; purchaseDate: Date | null; usefulLifeMonths: number | null; salvageValue: number | null },
  asOf: Date,
): number | null {
  if (a.purchaseCost === null || !a.purchaseDate || !a.usefulLifeMonths || a.usefulLifeMonths <= 0) return null;
  const salvage = Math.min(a.salvageValue ?? 0, a.purchaseCost);
  const months =
    (asOf.getUTCFullYear() - a.purchaseDate.getUTCFullYear()) * 12 +
    (asOf.getUTCMonth() - a.purchaseDate.getUTCMonth()) -
    (asOf.getUTCDate() < a.purchaseDate.getUTCDate() ? 1 : 0);
  const used = Math.min(Math.max(months, 0), a.usefulLifeMonths);
  const value = a.purchaseCost - ((a.purchaseCost - salvage) * used) / a.usefulLifeMonths;
  return Math.round(value * 100) / 100;
}
