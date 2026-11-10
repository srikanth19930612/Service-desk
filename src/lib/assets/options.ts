// Option lists for asset forms.
import { db } from "@/lib/db";

export type AssetOptions = Awaited<ReturnType<typeof loadAssetOptions>>;

export async function loadAssetOptions() {
  const [products, states, sites, departments, vendors, types] = await Promise.all([
    db.product.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, include: { productType: { select: { name: true } } } }),
    db.assetState.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.department.findMany({ orderBy: { name: "asc" } }),
    db.vendor.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.productType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
  ]);
  const opt = (rows: { id: string; name: string }[]) => rows.map((r) => ({ value: r.id, label: r.name }));
  return {
    product: products.map((p) => ({ value: p.id, label: `${p.name} (${p.productType.name})`, typeId: p.productTypeId })),
    state: states.map((s) => ({ value: s.id, label: s.name, systemKey: s.systemKey })),
    site: opt(sites),
    department: opt(departments),
    vendor: opt(vendors),
    productType: opt(types),
  };
}
