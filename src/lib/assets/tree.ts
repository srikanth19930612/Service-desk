// The asset tree beside the asset list: product kinds, then product types, with counts of the
// assets the person can see (counted within their scope, so the tree never reveals others).
import type { ProductKind } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { ScopedUser } from "@/lib/requests/scope";
import { assetWhereFor } from "./scope";

export const KIND_LABEL: Record<ProductKind, string> = { IT: "IT assets", NON_IT: "Non-IT assets", COMPONENT: "Components" };
export const KINDS = Object.keys(KIND_LABEL) as ProductKind[];
export const isKind = (v: unknown): v is ProductKind => typeof v === "string" && (KINDS as string[]).includes(v);

export type TreeKind = { kind: ProductKind; label: string; count: number; types: { id: string; name: string; count: number }[] };

export async function assetTree(user: ScopedUser): Promise<TreeKind[]> {
  const scope = assetWhereFor(user, "view");
  if (!scope) return [];
  // groupBy cannot group on a relation's column, so count per product and fold up.
  const [byProduct, products, types] = await Promise.all([
    db.asset.groupBy({ by: ["productId"], where: scope, _count: { _all: true } }),
    db.product.findMany({ select: { id: true, productTypeId: true } }),
    db.productType.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, kind: true } }),
  ]);
  const typeOf = new Map(products.map((p) => [p.id, p.productTypeId]));
  const perType = new Map<string, number>();
  for (const row of byProduct) {
    const t = typeOf.get(row.productId);
    if (t) perType.set(t, (perType.get(t) ?? 0) + row._count._all);
  }
  return KINDS.map((kind) => {
    const list = types.filter((t) => t.kind === kind).map((t) => ({ id: t.id, name: t.name, count: perType.get(t.id) ?? 0 }));
    return { kind, label: KIND_LABEL[kind], count: list.reduce((n, t) => n + t.count, 0), types: list };
  });
}
