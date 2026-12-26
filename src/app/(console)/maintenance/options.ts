// Option lists for the maintenance schedule form.
import { appTimeZone } from "@/lib/time";
import { assetWhereFor } from "@/lib/assets/scope";
import { db } from "@/lib/db";
import { withParentNames } from "@/lib/requests/category-choices";
import type { ScopedUser } from "@/lib/requests/scope";

/** `keepAssetIds`: assets already on the schedule stay listed even when out of the person's view. */
export async function loadMaintenanceOptions(user: ScopedUser, keepAssetIds: string[] = []) {
  const named = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const inOrder = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }], select: { id: true, name: true } };
  const [site, category, subCategory, item, impact, urgency, level, mode, requestType] = await Promise.all([
    db.site.findMany({ where: { isActive: true }, ...named }),
    // Phase 490: categories, sub categories and items in the order Setup gives them.
    db.category.findMany({ where: { isActive: true }, ...inOrder }),
    db.subCategory.findMany({ where: { isActive: true }, orderBy: inOrder.orderBy, select: { id: true, name: true, categoryId: true } }),
    db.item.findMany({ where: { isActive: true }, orderBy: inOrder.orderBy, select: { id: true, name: true, subCategoryId: true } }),
    db.impact.findMany({ where: { isActive: true }, ...named }),
    db.urgency.findMany({ where: { isActive: true }, ...named }),
    db.level.findMany({ where: { isActive: true }, ...named }),
    db.mode.findMany({ where: { isActive: true }, ...named }),
    db.requestType.findMany({ where: { isActive: true }, ...named }),
  ]);
  const [template, group, technician, priority, changeType, sites] = await Promise.all([
    db.requestTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.priority.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    db.changeType.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true } }),
    db.site.findMany({ select: { timeZone: true } }),
  ]);
  // A request starts in one of its open, in-progress or on-hold statuses.
  const statuses = await db.status.findMany({ where: { isActive: true, statusType: { not: "COMPLETED" } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } });
  const assetScope = assetWhereFor(user, "view");
  const select = { id: true, tag: true, name: true } as const;
  const [first, own] = await Promise.all([
    assetScope ? db.asset.findMany({ where: { AND: [assetScope, { isDeleted: false }] }, orderBy: { tag: "asc" }, take: 500, select }) : [],
    // Phase 282: the schedule's own assets are listed however far down the tags they sort; past the
    // first 500 they had no choice on the form, and the next save dropped them.
    keepAssetIds.length ? db.asset.findMany({ where: { id: { in: keepAssetIds }, isDeleted: false }, select }) : [],
  ]);
  const assets = [...new Map([...first, ...own].map((a) => [a.id, a])).values()].sort((a, b) => a.tag.localeCompare(b.tag));
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  // These lists stand alone: a name used under several parents says which one it is.
  const tree = {
    category: opt(category),
    subCategory: subCategory.map((s) => ({ value: s.id, label: s.name, parent: s.categoryId })),
    item: item.map((i) => ({ value: i.id, label: i.name, parent: i.subCategoryId })),
  };
  return {
    template: opt(template),
    group: opt(group),
    technician: opt(technician),
    priority: opt(priority),
    changeType: opt(changeType),
    zones: [...new Set([...sites.map((s) => s.timeZone), appTimeZone(), "UTC"])],
    assets: assets.map((a) => ({ value: a.id, label: `${a.tag} ${a.name}` })),
    requestFields: { statusId: opt(statuses), siteId: opt(site), categoryId: tree.category, subCategoryId: withParentNames(tree, "subCategory"), itemId: withParentNames(tree, "item"), impactId: opt(impact), urgencyId: opt(urgency), levelId: opt(level), modeId: opt(mode), requestTypeId: opt(requestType) } as Record<string, { value: string; label: string }[]>,
  };
}
