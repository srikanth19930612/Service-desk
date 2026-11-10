// Currencies besides the base one (Setup > Currencies), as in the reference: each with its
// symbol and exchange rate, the units of it that one unit of the base currency buys. Purchase
// orders pick one of them; their totals convert back to the base currency for approval limits.
import * as z from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";

type Tx = Prisma.TransactionClient | typeof db;

const ISO = new Set(Intl.supportedValuesOf("currency"));
const names = new Intl.DisplayNames(["en"], { type: "currency" });

/** "US Dollar" for "USD" (English names from the runtime). */
export const currencyName = (code: string) => names.of(code) ?? code;

/** The short symbol a currency is usually written with ("$" for USD). */
export function defaultSymbol(code: string) {
  const parts = new Intl.NumberFormat("en", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" }).formatToParts(0);
  return parts.find((p) => p.type === "currency")?.value ?? code;
}

/** Every ISO currency the runtime knows, for the "New currency" picker. */
export const isoCurrencies = () => [...ISO].map((code) => ({ code, name: currencyName(code) }));

export const CurrencySchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .refine((c) => ISO.has(c), { error: "Choose a currency." }),
  symbol: z.string().trim().max(8, { error: "8 characters at most." }).optional(),
  exchangeRate: z.coerce.number({ error: "Enter a number." }).positive({ error: "Must be more than 0." }).max(1_000_000_000, { error: "Too large." }),
});
export type CurrencyInput = z.infer<typeof CurrencySchema>;

export class CurrencyError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export async function saveCurrency(id: string | null, input: CurrencyInput, actorId: string) {
  const base = (await getSetting("operations")).currency;
  if (input.code === base) throw new CurrencyError("That is the base currency.", { code: ["That is the base currency; its rate is always 1."] });
  const taken = await db.currency.findFirst({ where: { code: input.code, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
  if (taken) throw new CurrencyError("That currency is already listed.", { code: ["Already listed."] });
  const data = { code: input.code, name: currencyName(input.code), symbol: input.symbol || defaultSymbol(input.code), exchangeRate: input.exchangeRate };
  const row = id ? await db.currency.update({ where: { id }, data }) : await db.currency.create({ data });
  await audit({ actorId, action: id ? "update" : "create", entityType: "Currency", entityId: row.id, changes: { ...data, exchangeRate: String(data.exchangeRate) } });
  return row;
}

/** Removes a currency. Orders already in it keep their code; their totals stop converting. */
export async function deleteCurrency(id: string, actorId: string) {
  const done = await db.currency.deleteMany({ where: { id } });
  if (done.count) await audit({ actorId, action: "delete", entityType: "Currency", entityId: id });
}

/** The base currency, then the listed ones: the choices on a purchase order. */
export async function currencyChoices(tx: Tx = db) {
  const [ops, list] = await Promise.all([getSetting("operations", tx), tx.currency.findMany({ orderBy: { code: "asc" } })]);
  return { base: ops.currency, list };
}

/** Whether a code may be picked on an order: the base currency or a listed one. */
export async function isUsableCurrency(code: string, tx: Tx = db) {
  const { base, list } = await currencyChoices(tx);
  return code === base || list.some((c) => c.code === code);
}

/**
 * An amount in the base currency: as it is for the base currency (or none), divided by the
 * rate for a listed one, rounded to cents. Null when the currency is not listed.
 */
export async function toBase(amount: number, currency: string | null, tx: Tx = db): Promise<number | null> {
  const base = (await getSetting("operations", tx)).currency;
  if (!currency || currency === base) return amount;
  const row = await tx.currency.findUnique({ where: { code: currency }, select: { exchangeRate: true } });
  if (!row) return null;
  return Math.round((amount / Number(row.exchangeRate)) * 100) / 100;
}

/**
 * An amount in the base currency, in another: as it is for the base currency (or none),
 * times the rate for a listed one, rounded to cents. Null when the currency is not listed.
 */
export async function fromBase(amount: number, currency: string | null, tx: Tx = db): Promise<number | null> {
  const base = (await getSetting("operations", tx)).currency;
  if (!currency || currency === base) return amount;
  const row = await tx.currency.findUnique({ where: { code: currency }, select: { exchangeRate: true } });
  if (!row) return null;
  return Math.round(amount * Number(row.exchangeRate) * 100) / 100;
}
