// Phase 226: custom view conditions on numbers worked out per record rather than stored (a purchase
// order's totals, from its lines; Phase 227: a project's % completed, actual hours and actual cost).
// Each such condition becomes the records it matches, worked out with the same functions the
// record's page shows, before the list filters. Server only.
import { db } from "@/lib/db";
import { projectProgress } from "@/lib/projects/service";
import { projectActualFigures } from "@/lib/projects/sort";
import { loggedTime } from "@/lib/projects/sort-ids";
import { LIVE_TASK } from "@/lib/projects/trash";
import { orderTotals } from "@/lib/purchases/totals";
import { numberMatches, type Condition, type FieldCatalogue } from "@/lib/record-criteria";
import type { WorkedMatches } from "@/lib/record-criteria-where";

/** A record's worked-out values, by name (null: the record has none, as its page shows none). */
type Worked = { id: string; values: Record<string, number | null> };

/** Every order's totals (the trash's too: the list's own filter keeps or leaves them out). */
async function purchaseTotals(): Promise<Worked[]> {
  const orders = await db.purchaseOrder.findMany({
    select: { id: true, discountPercent: true, shippingCost: true, taxShipping: true, salesTaxPercent: true, additionalTaxPercent: true, costAdjustment: true, lines: { select: { quantity: true, unitPrice: true, taxRate: true } } },
  });
  return orders.map((o) => {
    const t = orderTotals(o.lines, o);
    return {
      id: o.id,
      values: { "purchase.subTotal": t.subTotal, "purchase.discount": t.discount, "purchase.net": t.net, "purchase.salesTax": t.salesTax, "purchase.additionalTax": t.additionalTax, "purchase.total": t.total },
    };
  });
}

/**
 * Phase 227: every project's % completed (the figure entered, else its live tasks' progress) and its
 * actual hours and cost (the time logged; the cost worked out at closure when there is one), as the
 * project list and page show them.
 */
async function projectFigures(): Promise<Worked[]> {
  const projects = await db.project.findMany({ select: { id: true, percentComplete: true, actualCost: true, tasks: { where: LIVE_TASK, select: { percent: true, estimatedHours: true } } } });
  const logged = await loggedTime(projects.map((p) => p.id));
  return projects.map((p) => {
    const actual = projectActualFigures({ actualCost: p.actualCost }, logged.get(p.id));
    return { id: p.id, values: { "project.percent": p.percentComplete ?? projectProgress(p.tasks), "project.actualHours": actual.hours, "project.actualCost": actual.cost } };
  });
}

/** The worked-out values a catalogue can name (`worked`), by the source that works them out. */
const SOURCES: Record<string, () => Promise<Worked[]>> = {
  "purchase.subTotal": purchaseTotals,
  "purchase.discount": purchaseTotals,
  "purchase.net": purchaseTotals,
  "purchase.salesTax": purchaseTotals,
  "purchase.additionalTax": purchaseTotals,
  "purchase.total": purchaseTotals,
  "project.percent": projectFigures,
  "project.actualHours": projectFigures,
  "project.actualCost": projectFigures,
};
export const WORKED_VALUES = Object.keys(SOURCES);

/**
 * The records each worked-out condition matches, for `criteriaWhere`. Each source is read once for all
 * of a view's conditions on it.
 */
export async function workedMatches(conditions: Condition[], fields: FieldCatalogue): Promise<WorkedMatches> {
  const found = new Map<Condition, string[]>();
  const read = new Map<() => Promise<Worked[]>, Worked[]>();
  for (const c of conditions) {
    const field = Object.hasOwn(fields, c.field) ? fields[c.field] : undefined;
    if (field?.kind !== "worked" || !Object.hasOwn(SOURCES, field.worked)) continue;
    const source = SOURCES[field.worked];
    if (!read.has(source)) read.set(source, await source());
    const values = Array.isArray(c.value) ? c.value : c.value ? [c.value] : [];
    found.set(
      c,
      read
        .get(source)!
        .filter((r) => numberMatches(r.values[field.worked] ?? null, c.operator, values))
        .map((r) => r.id),
    );
  }
  return (c) => found.get(c);
}
