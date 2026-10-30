// Option lists for request forms and the criteria / rule editors.
import { db } from "@/lib/db";
import { getSetting } from "@/lib/settings";

export type Option = { value: string; label: string };
export type RequestOptions = Awaited<ReturnType<typeof loadRequestOptions>>;

const named = (rows: { id: string; name: string }[]): Option[] => rows.map((r) => ({ value: r.id, label: r.name }));
const sorted = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };

/** Everything a request form or rule editor may offer. Inactive values are excluded. */
export async function loadRequestOptions() {
  const [statuses, priorities, impacts, urgencies, levels, modes, requestTypes, closureCodes, categories, subCategories, items, groups, technicians, sites, departments, templates, taskTypes, worklogTypes] =
    await Promise.all([
      db.status.findMany({ where: { isActive: true }, ...sorted }),
      db.priority.findMany({ where: { isActive: true }, ...sorted }),
      db.impact.findMany({ where: { isActive: true }, ...sorted }),
      db.urgency.findMany({ where: { isActive: true }, ...sorted }),
      db.level.findMany({ where: { isActive: true }, ...sorted }),
      db.mode.findMany({ where: { isActive: true }, ...sorted }),
      db.requestType.findMany({ where: { isActive: true }, ...sorted }),
      db.closureCode.findMany({ where: { isActive: true }, ...sorted }),
      db.category.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      db.subCategory.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      db.item.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      db.user.findMany({
        where: { userType: "TECHNICIAN", isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, technicianGroups: { select: { groupId: true } } },
      }),
      db.site.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      db.department.findMany({ orderBy: { name: "asc" } }),
      db.requestTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
      db.taskType.findMany({ where: { isActive: true }, ...sorted }),
      db.worklogType.findMany({ where: { isActive: true }, ...sorted }),
    ]);
  return {
    status: statuses.map((s) => ({ value: s.id, label: s.name, statusType: s.statusType, systemKey: s.systemKey })),
    priority: named(priorities),
    impact: named(impacts),
    urgency: named(urgencies),
    level: named(levels),
    mode: named(modes),
    requestType: named(requestTypes),
    closureCode: named(closureCodes),
    category: named(categories),
    subCategory: subCategories.map((s) => ({ value: s.id, label: s.name, parent: s.categoryId })),
    item: items.map((i) => ({ value: i.id, label: i.name, parent: i.subCategoryId })),
    group: named(groups),
    technician: technicians.map((t) => ({ value: t.id, label: t.name, groups: t.technicianGroups.map((g) => g.groupId) })),
    site: named(sites),
    department: named(departments),
    template: templates.map((t) => ({ value: t.id, label: t.name, kind: t.kind })),
    taskType: named(taskTypes),
    worklogType: named(worklogTypes),
  };
}

/**
 * The lists a template's requester view needs, and nothing else: the portal form goes to
 * requesters' browsers, so technicians, groups and statuses are never in it.
 */
export async function loadRequesterOptions(shown: readonly string[]): Promise<RequestOptions> {
  const all = await loadRequestOptions();
  const none = Object.fromEntries(Object.keys(all).map((k) => [k, []])) as unknown as RequestOptions;
  const pick = <K extends keyof RequestOptions>(key: K, field: string) => (shown.includes(field) ? all[key] : none[key]);
  return {
    ...none,
    requestType: pick("requestType", "requestTypeId"),
    impact: pick("impact", "impactId"),
    urgency: pick("urgency", "urgencyId"),
    priority: pick("priority", "priorityId"),
    site: pick("site", "siteId"),
    category: pick("category", "categoryId"),
    subCategory: pick("subCategory", "subCategoryId"),
    item: pick("item", "itemId"),
  };
}

/**
 * Service request SLAs a person may pick on the form, when Request settings let them (none:
 * the field is not shown). The request's site's and those for every site.
 */
export async function serviceSlaOptions(siteId: string | null = null) {
  if ((await getSetting("requests")).srSlaMode === "CONDITION") return undefined;
  const slas = await db.sla.findMany({
    where: { isActive: true, kind: "SERVICE_REQUEST", OR: [{ siteId: null }, ...(siteId ? [{ siteId }] : [])] },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true },
  });
  return slas.map((s) => ({ value: s.id, label: s.name }));
}
