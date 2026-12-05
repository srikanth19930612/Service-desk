// Phase 341: what the portal's Assets tab lists for one person: everything issued to them, as the
// reference's Assets tab does (assets, loaned assets, consumables and software licences), with the
// assets filtered by whether they confirmed receipt. Only the person's own items; licence keys are
// never read. Server only.
import { allocated } from "@/lib/consumables";
import { db } from "@/lib/db";

export const ASSET_VIEWS = {
  assets: "My assets",
  loans: "Loaned to me",
  consumables: "Consumables given to me",
  licences: "My software licences",
} as const;
export type AssetView = keyof typeof ASSET_VIEWS;
export const parseAssetView = (v: unknown): AssetView => (typeof v === "string" && Object.hasOwn(ASSET_VIEWS, v) ? (v as AssetView) : "assets");

/** The receipt filter on the person's assets: the reference filters by acknowledgement status. */
export const RECEIPT_FILTERS = {
  all: "All",
  waiting: "Waiting for you",
  confirmed: "Confirmed",
  disputed: "Not with you",
  none: "Not asked",
} as const;
export type ReceiptFilter = keyof typeof RECEIPT_FILTERS;
export const parseReceipt = (v: unknown): ReceiptFilter => (typeof v === "string" && Object.hasOwn(RECEIPT_FILTERS, v) ? (v as ReceiptFilter) : "all");

const RECEIPT_STATUS: Record<Exclude<ReceiptFilter, "all" | "none">, "PENDING" | "ACCEPTED" | "REJECTED"> = { waiting: "PENDING", confirmed: "ACCEPTED", disputed: "REJECTED" };

/** Whether an asset's latest acknowledgement (or none) passes the receipt filter. Pure. */
export function matchesReceipt(latest: string | null | undefined, filter: ReceiptFilter): boolean {
  if (filter === "all") return true;
  if (filter === "none") return !latest;
  return latest === RECEIPT_STATUS[filter];
}

/** The person's assets (lent ones included: lending makes the borrower the holder), with the loan's return date. */
export async function myAssets(userId: string) {
  const [assets, loans] = await Promise.all([
    db.asset.findMany({
      where: { userId, isDeleted: false },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        tag: true,
        serialNumber: true,
        assignedAt: true,
        product: { select: { name: true } },
        acknowledgements: { where: { userId }, orderBy: { requestedAt: "desc" }, take: 1, select: { id: true, status: true } },
      },
    }),
    db.assetLoan.findMany({ where: { userId, returnedAt: null, asset: { isDeleted: false } }, select: { assetId: true, dueAt: true, loanedAt: true } }),
  ]);
  const loanOf = new Map(loans.map((l) => [l.assetId, l]));
  return assets.map((a) => ({ ...a, receipt: a.acknowledgements[0] ?? null, loan: loanOf.get(a.id) ?? null }));
}

/**
 * Consumables given to the person: each issue with its later changes, at the amount it gives now;
 * an issue changed down to nothing is left out.
 */
export async function myConsumables(userId: string) {
  const issues = await db.consumableMovement.findMany({
    where: { userId, kind: "ISSUE", correctsId: null },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      quantity: true,
      createdAt: true,
      corrections: { select: { quantity: true } },
      consumable: { select: { name: true, unit: true } },
      request: { select: { number: true, kind: true, requesterId: true, createdById: true, isDeleted: true } },
    },
  });
  return issues
    .map((i) => ({
      id: i.id,
      name: i.consumable.name,
      unit: i.consumable.unit,
      quantity: allocated(i),
      issuedAt: i.createdAt,
      // The request it was given for, when that request is the person's own.
      request: i.request && !i.request.isDeleted && (i.request.requesterId === userId || i.request.createdById === userId) ? { number: i.request.number, kind: i.request.kind } : null,
    }))
    .filter((i) => i.quantity > 0);
}

/** Software licences allocated to the person themself (not to a computer they hold). Never the key. */
export async function myLicences(userId: string) {
  const rows = await db.licenseAllocation.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      createdAt: true,
      license: { select: { name: true, expiresAt: true, software: { select: { name: true } } } },
    },
  });
  return rows.map((r) => ({ id: r.id, software: r.license.software.name, licence: r.license.name, expiresAt: r.license.expiresAt, allocatedAt: r.createdAt }));
}
