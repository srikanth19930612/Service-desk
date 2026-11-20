// Purchase order and contract templates: values that prefill the New forms (the forms' own
// validation applies on save). Pure: no database access.
import { DateTime } from "luxon";
import { PURCHASE_MAX_LINES } from "@/lib/purchases/line-rows";

export type TemplateLine = { productId: string | null; description: string; quantity: number; unitPrice: number };

const str = (j: Record<string, unknown>, k: string) => (typeof j[k] === "string" && (j[k] as string).trim() ? (j[k] as string) : undefined);
const obj = (json: unknown): Record<string, unknown> => (json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : {});

export const PURCHASE_TEMPLATE_KEYS = ["title", "vendorId", "costCenterId", "glCodeId", "siteId", "notes"] as const;
export const CONTRACT_TEMPLATE_KEYS = ["name", "description", "contractTypeId", "vendorId", "value", "notifyDaysBefore"] as const;

export function purchaseTemplateDefaults(json: unknown) {
  const j = obj(json);
  return Object.fromEntries(PURCHASE_TEMPLATE_KEYS.flatMap((k) => (str(j, k) ? [[k, str(j, k)!]] : []))) as Partial<Record<(typeof PURCHASE_TEMPLATE_KEYS)[number], string>>;
}

/** Stored lines, at most as many as an order holds (Phase 277: the order form draws a row for each). */
export function purchaseTemplateLines(json: unknown): TemplateLine[] {
  if (!Array.isArray(json)) return [];
  return json
    .flatMap((l) =>
      l && typeof l.description === "string" && l.description.trim() && Number.isInteger(l.quantity) && l.quantity > 0 && typeof l.unitPrice === "number" && l.unitPrice >= 0
        ? [{ productId: typeof l.productId === "string" ? l.productId : null, description: l.description, quantity: l.quantity, unitPrice: l.unitPrice }]
        : [],
    )
    .slice(0, PURCHASE_MAX_LINES);
}

/**
 * Lines from the admin form, one per line: "Description; quantity; unit price; product".
 * The product is optional and must match a product's name exactly.
 */
export function readPurchaseLines(text: string, products: { id: string; name: string }[]): { lines: TemplateLine[]; error?: string } {
  const lines: TemplateLine[] = [];
  for (const raw of text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)) {
    const [description, qty, price, product] = raw.split(";").map((c) => c.trim());
    const quantity = Number(qty || "1");
    const unitPrice = Number((price || "0").replace(/,/g, ""));
    if (!description) return { lines, error: `A line needs a description ("${raw}").` };
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100_000) return { lines, error: `The quantity must be a whole number ("${raw}").` };
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return { lines, error: `The unit price must be a number ("${raw}").` };
    const p = product ? products.find((x) => x.name.toLowerCase() === product.toLowerCase()) : null;
    if (product && !p) return { lines, error: `There is no product called "${product}".` };
    lines.push({ productId: p?.id ?? null, description: description.slice(0, 300), quantity, unitPrice: Math.round(unitPrice * 100) / 100 });
  }
  if (lines.length > PURCHASE_MAX_LINES) return { lines, error: `Up to ${PURCHASE_MAX_LINES} lines (as many as an order holds).` };
  return { lines };
}

export const purchaseLinesAsText = (lines: TemplateLine[], products: { id: string; name: string }[]) =>
  lines.map((l) => [l.description, l.quantity, l.unitPrice, products.find((p) => p.id === l.productId)?.name ?? ""].join("; ").replace(/; $/, "")).join("\n");

export function contractTemplateDefaults(json: unknown) {
  const j = obj(json);
  return Object.fromEntries(CONTRACT_TEMPLATE_KEYS.flatMap((k) => (str(j, k) ? [[k, str(j, k)!]] : []))) as Partial<Record<(typeof CONTRACT_TEMPLATE_KEYS)[number], string>>;
}

/**
 * Values for the New contract form: the template's values, starting today (in the desk's
 * zone) and ending the usual number of months later, the day before the anniversary
 * (luxon keeps month ends sensible: Jan 31 + 1 month is Feb 28/29).
 */
export function contractFormValues(t: { defaults: unknown; durationMonths: number | null }, zone: string, now = new Date()) {
  const start = DateTime.fromJSDate(now, { zone }).startOf("day");
  const end = t.durationMonths ? start.plus({ months: t.durationMonths }).minus({ days: 1 }) : null;
  return { ...contractTemplateDefaults(t.defaults), startDate: start.toFormat("yyyy-MM-dd"), ...(end ? { endDate: end.toFormat("yyyy-MM-dd") } : {}) };
}
