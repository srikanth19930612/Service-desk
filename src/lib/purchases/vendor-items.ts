// Vendors' prices for products and services (the reference's "Associated vendors"), and the
// defaults a purchase order line takes from them.
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { fromBase } from "@/lib/currencies";
import { db } from "@/lib/db";

export class VendorItemError extends Error {
  constructor(
    message: string,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const optId = z.preprocess((v) => (v === "" || v === undefined ? null : v), z.string().max(100).nullable());
const num = (max: number) => z.preprocess((v) => (v === "" || v === undefined || v === null ? 0 : v), z.coerce.number().min(0, { error: "Not negative." }).max(max));

export const VendorItemSchema = z.object({
  vendorId: z.string().min(1, { error: "Choose a vendor." }).max(100),
  productId: optId,
  serviceId: optId,
  price: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number({ error: "Enter a price." }).min(0, { error: "Not negative." }).max(100_000_000)),
  taxRate: num(100),
  years: num(100).pipe(z.number().int({ error: "Whole years." })),
  months: num(11).pipe(z.number().int({ error: "Whole months." })),
  maintenanceVendorId: optId,
  comments: z.preprocess((v) => (v === "" ? null : v), z.string().trim().max(500).nullable().default(null)),
});
/** Form values: only the vendor is always there (empty fields mean none, or 0). */
export type VendorItemInput = Partial<z.input<typeof VendorItemSchema>> & { vendorId: string };

/** Years and months of a period stored in months, as the reference shows it ("1 yrs, 6 months"). */
export function periodLabel(months: number) {
  return `${Math.floor(months / 12)} yrs, ${months % 12} months`;
}

/** Adds or changes one vendor's price for a product or a service. */
export async function saveVendorItem(id: string | null, input: VendorItemInput, actorId: string) {
  const parsed = VendorItemSchema.safeParse(input);
  if (!parsed.success) throw new VendorItemError("Check the highlighted fields.", z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const d = parsed.data;
  if (Boolean(d.productId) === Boolean(d.serviceId)) throw new VendorItemError("A price is for one product or one service.");
  const data = {
    vendorId: d.vendorId,
    productId: d.productId,
    serviceId: d.serviceId,
    price: new Prisma.Decimal(d.price.toFixed(2)),
    taxRate: new Prisma.Decimal(d.taxRate.toFixed(2)),
    periodMonths: d.years * 12 + d.months,
    // Maintenance is a product's (a service is the maintenance).
    maintenanceVendorId: d.productId ? d.maintenanceVendorId : null,
    comments: d.comments,
  };
  try {
    const row = id ? await db.vendorItem.update({ where: { id }, data }) : await db.vendorItem.create({ data });
    await audit({ actorId, action: id ? "update" : "create", entityType: "VendorItem", entityId: row.id, changes: { ...data, price: d.price, taxRate: d.taxRate } });
    return row;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      throw new VendorItemError("This vendor already has a price for it; change that one.", { vendorId: ["Already associated."] });
    }
    throw err;
  }
}

export async function deleteVendorItem(id: string, actorId: string) {
  const done = await db.vendorItem.deleteMany({ where: { id } });
  if (done.count) await audit({ actorId, action: "delete", entityType: "VendorItem", entityId: id });
}

/** The prices for one product, one service, or everything one vendor sells. */
export function vendorItemsFor(where: { productId: string } | { serviceId: string } | { vendorId: string }) {
  return db.vendorItem.findMany({
    where,
    include: { vendor: { select: { id: true, name: true } }, maintenanceVendor: { select: { name: true } }, product: { select: { id: true, name: true } }, service: { select: { id: true, name: true } } },
    orderBy: [{ vendor: { name: "asc" } }, { createdAt: "asc" }],
  });
}

/**
 * The price and tax rate of an order line whose price was left empty: the order vendor's price
 * for the item, else the item's own cost, converted into the order's currency. The vendor's tax
 * rate comes with its price, and only then, so saving an order again never changes its lines.
 * An entered price is kept as it is, with the tax entered (empty is 0).
 */
export async function lineDefaults<T extends string | number>(line: { vendorId: string | null; currency: string | null; productId: string | null; serviceId: string | null; price: T | null; taxRate: T | null }) {
  if (line.price !== null) return { unitPrice: line.price, taxRate: line.taxRate ?? 0 };
  const item = line.productId ? { productId: line.productId } : line.serviceId ? { serviceId: line.serviceId } : null;
  if (!item) return { unitPrice: 0, taxRate: line.taxRate ?? 0 };
  const priced = line.vendorId ? await db.vendorItem.findFirst({ where: { vendorId: line.vendorId, ...item }, select: { price: true, taxRate: true } }) : null;
  const cost = priced
    ? Number(priced.price)
    : Number(
        (line.productId
          ? await db.product.findUnique({ where: { id: line.productId }, select: { cost: true } })
          : await db.service.findUnique({ where: { id: line.serviceId! }, select: { cost: true } }))?.cost ?? 0,
      );
  // Prices are kept in the base currency; an unlisted order currency keeps them as they are.
  const unitPrice = (await fromBase(cost, line.currency)) ?? cost;
  return { unitPrice, taxRate: line.taxRate ?? (priced ? Number(priced.taxRate) : 0) };
}
