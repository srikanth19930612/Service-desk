// Option lists for purchase order forms.
import { db } from "@/lib/db";

export async function loadPurchaseOptions() {
  const active = { where: { isActive: true }, orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const [vendor, costCenter, glCode, site, product, technician] = await Promise.all([
    db.vendor.findMany(active),
    db.costCenter.findMany(active),
    db.glCode.findMany(active),
    db.site.findMany(active),
    db.product.findMany(active),
    db.user.findMany({ where: { isActive: true, userType: "TECHNICIAN" }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  return { vendor: opt(vendor), costCenter: opt(costCenter), glCode: opt(glCode), site: opt(site), product: opt(product), technician: opt(technician) };
}
