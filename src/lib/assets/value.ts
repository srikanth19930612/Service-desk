// Book value by depreciation method. Pure, so it is unit tested directly.

export type DepreciationMethod = "STRAIGHT_LINE" | "DECLINING_BALANCE" | "SUM_OF_YEARS";

export const DEPRECIATION_LABEL: Record<DepreciationMethod, string> = {
  STRAIGHT_LINE: "Straight line",
  DECLINING_BALANCE: "Declining balance (double)",
  SUM_OF_YEARS: "Sum of the years' digits",
};

/** Whole months from purchase to `asOf` (a month counts once its day is reached). */
function monthsBetween(from: Date, asOf: Date) {
  return (asOf.getUTCFullYear() - from.getUTCFullYear()) * 12 + (asOf.getUTCMonth() - from.getUTCMonth()) - (asOf.getUTCDate() < from.getUTCDate() ? 1 : 0);
}

/**
 * Value after `asOf`, losing (cost - salvage) over the useful life in whole months:
 * - straight line: evenly;
 * - declining balance: twice the straight-line rate on what is left each month, never below
 *   the salvage value, reaching it at the end of the life;
 * - sum of the years' digits: more in the early months, in proportion to the months left.
 * Returns null when cost, purchase date or useful life is missing.
 */
export function bookValue(
  a: { purchaseCost: number | null; purchaseDate: Date | null; usefulLifeMonths: number | null; salvageValue: number | null; depreciationMethod?: DepreciationMethod | null },
  asOf: Date,
): number | null {
  if (a.purchaseCost === null || !a.purchaseDate || !a.usefulLifeMonths || a.usefulLifeMonths <= 0) return null;
  const n = a.usefulLifeMonths;
  const cost = a.purchaseCost;
  const salvage = Math.min(a.salvageValue ?? 0, cost);
  const used = Math.min(Math.max(monthsBetween(a.purchaseDate, asOf), 0), n);
  let value: number;
  switch (a.depreciationMethod ?? "STRAIGHT_LINE") {
    case "DECLINING_BALANCE":
      value = used >= n ? salvage : Math.max(salvage, cost * Math.pow(1 - 2 / n, used));
      break;
    case "SUM_OF_YEARS": {
      // Months used weighted n, n-1, …: the share lost after m months is m(2n - m + 1) / (n(n + 1)).
      const share = (used * (2 * n - used + 1)) / (n * (n + 1));
      value = cost - (cost - salvage) * share;
      break;
    }
    default:
      value = cost - ((cost - salvage) * used) / n;
  }
  return Math.round(value * 100) / 100;
}
