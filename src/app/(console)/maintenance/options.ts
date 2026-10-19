// Option lists for the maintenance schedule form.
import { appTimeZone } from "@/lib/time";
import { db } from "@/lib/db";

export async function loadMaintenanceOptions() {
  const named = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };
  const [site, category, subCategory, item, impact, urgency, level, mode, requestType] = await Promise.all([
    db.site.findMany({ where: { isActive: true }, ...named }),
    db.category.findMany({ where: { isActive: true }, ...named }),
    db.subCategory.findMany({ where: { isActive: true }, ...named }),
    db.item.findMany({ where: { isActive: true }, ...named }),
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
  const opt = (r: { id: string; name: string }[]) => r.map((x) => ({ value: x.id, label: x.name }));
  return {
    template: opt(template),
    group: opt(group),
    technician: opt(technician),
    priority: opt(priority),
    changeType: opt(changeType),
    zones: [...new Set([...sites.map((s) => s.timeZone), appTimeZone(), "UTC"])],
    requestFields: { siteId: opt(site), categoryId: opt(category), subCategoryId: opt(subCategory), itemId: opt(item), impactId: opt(impact), urgencyId: opt(urgency), levelId: opt(level), modeId: opt(mode), requestTypeId: opt(requestType) } as Record<string, { value: string; label: string }[]>,
  };
}
