// Amounts (purchase costs, order totals, contract values) in the desk's currency, set under
// Admin > Contract, purchase and project settings.
import { getSetting } from "@/lib/settings";

export const CURRENCIES = {
  INR: "Indian rupee",
  USD: "US dollar",
  EUR: "Euro",
  GBP: "Pound sterling",
  AED: "UAE dirham",
  SAR: "Saudi riyal",
  SGD: "Singapore dollar",
  AUD: "Australian dollar",
  CAD: "Canadian dollar",
  JPY: "Japanese yen",
  ZAR: "South African rand",
} as const;
export type CurrencyCode = keyof typeof CURRENCIES;

/** "₹1,23,456.00", "$1,234.00" … Pure. */
export function formatMoney(amount: number | string | { toString(): string } | null | undefined, currency: string) {
  if (amount === null || amount === undefined) return "—";
  const n = typeof amount === "number" ? amount : Number(amount.toString());
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

/** A formatter bound to the given currency, or to the configured one. */
export async function moneyFormatter(currency?: string | null) {
  const code = currency || (await getSetting("operations")).currency;
  return (amount: Parameters<typeof formatMoney>[0]) => formatMoney(amount, code);
}
