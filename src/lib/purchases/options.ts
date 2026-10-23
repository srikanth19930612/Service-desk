// Option lists for purchase order forms.
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";
import { currencyChoices } from "@/lib/currencies";

/** The values Setup fills into every new purchase order (a template's values win over these). */
export async function purchaseDefaultValues(): Promise<Record<string, unknown>> {
  const s = await getSetting("operations");
  const costCenter = s.poCostCenterId ? await db.costCenter.findFirst({ where: { id: s.poCostCenterId, isActive: true }, select: { id: true } }) : null;
  const out: Record<string, unknown> = {
    salesTaxPercent: s.poSalesTaxPercent || null,
    costCenterId: costCenter?.id ?? null,
    shippingAddress: s.poShippingAddress,
    billingAddress: s.poBillingAddress,
    terms: s.poTerms,
    signingAuthority: s.poSigningAuthority,
    notes: s.poRemarks,
  };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== null && v !== undefined && v !== ""));
}

/** Ids the order (or template) already uses, offered even when they have been switched off since. */
export type PurchaseKeep = Partial<Record<"vendorIds" | "costCenterIds" | "glCodeIds" | "siteIds" | "productIds" | "technicianIds" | "serviceIds", string[]>> & {
  /** The order's own currency code, kept as a choice even when no longer listed. */
  currency?: string | null;
};

/** The ids an order uses in its header and lines, for loadPurchaseOptions. */
export function purchaseKeep(order: { vendorId?: string | null; costCenterId?: string | null; glCodeId?: string | null; siteId?: string | null; ownerId?: string | null; currency?: string | null }, lines: { productId?: string | null; serviceId?: string | null; costCenterId?: string | null; glCodeId?: string | null }[] = []): PurchaseKeep {
  const ids = (...v: (string | null | undefined)[]) => [...new Set(v.filter((x): x is string => Boolean(x)))];
  return {
    vendorIds: ids(order.vendorId),
    costCenterIds: ids(order.costCenterId, ...lines.map((l) => l.costCenterId)),
    glCodeIds: ids(order.glCodeId, ...lines.map((l) => l.glCodeId)),
    siteIds: ids(order.siteId),
    technicianIds: ids(order.ownerId),
    productIds: ids(...lines.map((l) => l.productId)),
    serviceIds: ids(...lines.map((l) => l.serviceId)),
    currency: order.currency ?? null,
  };
}

export async function loadPurchaseOptions(keep: PurchaseKeep = {}) {
  const active = { where: { isActive: true }, orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const activeOr = (ids: string[] = []) => ({ ...active, where: ids.length ? { OR: [{ isActive: true }, { id: { in: ids } }] } : { isActive: true } });
  const [vendor, costCenter, glCode, site, product, technician, service, currencies] = await Promise.all([
    db.vendor.findMany(activeOr(keep.vendorIds)),
    db.costCenter.findMany(activeOr(keep.costCenterIds)),
    db.glCode.findMany(activeOr(keep.glCodeIds)),
    db.site.findMany(activeOr(keep.siteIds)),
    db.product.findMany(activeOr(keep.productIds)),
    db.user.findMany({
      where: keep.technicianIds?.length ? { userType: "TECHNICIAN", OR: [{ isActive: true }, { id: { in: keep.technicianIds } }] } : { isActive: true, userType: "TECHNICIAN" },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    db.service.findMany(activeOr(keep.serviceIds)),
    currencyChoices(),
  ]);
  // The base currency is the empty choice; an order keeps a code that is no longer listed.
  const currency = currencies.list.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` }));
  if (keep.currency && keep.currency !== currencies.base && !currency.some((c) => c.value === keep.currency)) currency.push({ value: keep.currency, label: `${keep.currency} (not listed)` });
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  return {
    vendor: opt(vendor),
    costCenter: opt(costCenter),
    glCode: opt(glCode),
    site: opt(site),
    product: opt(product),
    technician: opt(technician),
    service: opt(service),
    currency,
    baseCurrency: currencies.base,
  };
}
