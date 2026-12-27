// Phase 195: the purchase order list's Data Export (CSV), as the reference has it: all the orders
// the person may see (up to 10,000), the current view's, or the rows ticked in it. Pure: the route
// (src/app/(console)/purchases/export/route.ts) reads the orders and hands them here.
import { csvLine, csvMoment } from "@/lib/csv-out";
import { todayIso } from "@/lib/time";
import { formatCustomValue, parseValues, type CustomFieldDef } from "@/lib/requests/custom-fields";
import { PURCHASE_STATUS_LABEL } from "@/lib/purchases/labels";
import { itemNames } from "@/lib/purchases/list";

/** The most orders one export writes (the reference's "Upto 10000 records"). */
export const EXPORT_LIMIT = 10_000;
/** The most ticked rows an export takes (a page shows at most 100). */
export const EXPORT_SELECTED_LIMIT = 100;

export const EXPORT_CHOICES = ["all", "view", "selected"] as const;
export type ExportChoice = (typeof EXPORT_CHOICES)[number];
export const isExportChoice = (v: unknown): v is ExportChoice => typeof v === "string" && (EXPORT_CHOICES as readonly string[]).includes(v);

/** The reference's three choices, in its words. */
export const EXPORT_LABELS: Record<ExportChoice, string> = {
  all: "All data (up to 10,000 records)",
  view: "All data from the current view",
  selected: "Selected data from the current view",
};

/** The ticked rows' ids from the address: once each, without blanks or junk, at most EXPORT_SELECTED_LIMIT. */
export function exportIds(values: string[]): string[] {
  return [...new Set(values.map((v) => v.trim()).filter((v) => /^[A-Za-z0-9_-]{1,64}$/.test(v)))].slice(0, EXPORT_SELECTED_LIMIT);
}

export const PURCHASE_EXPORT_HEADER = [
  "PO #",
  "Name",
  "Status",
  "Vendor",
  "Requested by",
  "Owner",
  "Approved by",
  "Created date",
  "Required by",
  "Expected date",
  "Ordered date",
  "Closed date",
  "Updated date",
  "Cost center",
  "GL code",
  // Phase 266: the lines' (the reference's item-level), each once.
  "Item cost center",
  "Item GL code",
  "Site",
  "Service request",
  "Currency",
  "Total cost",
];

type Named = { name: string } | null | undefined;
export type ExportOrder = {
  number: number;
  title: string;
  status: keyof typeof PURCHASE_STATUS_LABEL;
  currency: string | null;
  customFields: unknown;
  createdAt: Date;
  updatedAt: Date;
  requiredBy: Date | null;
  expectedAt: Date | null;
  orderedAt: Date | null;
  closedAt: Date | null;
  vendor?: Named;
  requestedBy?: Named;
  owner?: Named;
  approvedBy?: Named;
  costCenter?: Named;
  glCode?: Named;
  site?: Named;
  /** Phase 266: the lines' cost centers and GL codes. */
  lines?: { costCenter?: Named; glCode?: Named }[];
};

export type ExportContext = {
  /** The purchase order prefix (Setup), e.g. "PO-". */
  prefix: string;
  /** The desk's currency, for orders without their own. */
  currency: string;
  /** The zone the person reads times in. */
  zone: string;
  /** The order's additional fields (Setup), as columns after the order's own. */
  defs: Pick<CustomFieldDef, "key" | "label" | "type" | "options">[];
};

// Calendar days (required by, expected) as the list shows them; moments in the person's zone, as the request export writes them.
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

/** One order's line: `total` is its total cost (lines, discount, taxes, shipping, adjustment), `request` the service request's reference. */
export function purchaseExportRow(p: ExportOrder, total: number, request: string | null, ctx: ExportContext): string {
  const values = parseValues(p.customFields);
  return csvLine([
    `${ctx.prefix}${p.number}`,
    p.title,
    PURCHASE_STATUS_LABEL[p.status]?.label ?? p.status,
    p.vendor?.name,
    p.requestedBy?.name,
    p.owner?.name,
    p.approvedBy?.name,
    csvMoment(p.createdAt, ctx.zone),
    day(p.requiredBy),
    day(p.expectedAt),
    csvMoment(p.orderedAt, ctx.zone),
    csvMoment(p.closedAt, ctx.zone),
    csvMoment(p.updatedAt, ctx.zone),
    p.costCenter?.name,
    p.glCode?.name,
    itemNames(p.lines ?? [], "costCenter", p.costCenter).join(", "),
    itemNames(p.lines ?? [], "glCode", p.glCode).join(", "),
    p.site?.name,
    request,
    p.currency ?? ctx.currency,
    total.toFixed(2),
    ...ctx.defs.map((d) => formatCustomValue(d, values[d.key])),
  ]);
}

/** The whole file: the header (with the additional fields), then one line per order; a BOM so spreadsheets read it as UTF-8. */
export function purchaseCsv(lines: string[], ctx: Pick<ExportContext, "defs">): string {
  return "﻿" + [csvLine([...PURCHASE_EXPORT_HEADER, ...ctx.defs.map((d) => d.label)]), ...lines].join("\r\n");
}

/** The file's name: the day it was made, where the person is. */
export const purchaseExportName = (now: Date, zone: string) => `purchase-orders-${todayIso(zone, now)}.csv`;
