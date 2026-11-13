// What the change and release lists' custom view builder offers: the columns (see
// custom-view-catalogues.ts) with each pick list's choices, and the additional fields. Server only.
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { catalogueOf, type BuilderField, type ViewModule } from "@/lib/custom-view-catalogues";
import { db } from "@/lib/db";
import type { CustomKind, CustomKinds, Option } from "@/lib/record-criteria";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { parseOptions } from "@/lib/requests/custom-fields";

export { CHANGE_CRITERIA, RELEASE_CRITERIA, catalogueOf, isViewModule, type BuilderField, type ViewModule } from "@/lib/custom-view-catalogues";

/** Additional fields of the module that conditions can test (active ones). */
async function customFieldsOf(module: ViewModule) {
  return db.recordField.findMany({
    where: { module: module === "changes" ? "CHANGE" : "RELEASE", isActive: true },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    select: { key: true, label: true, type: true, options: true },
  });
}

/** How a field type keeps its value (the shared custom field parser): dates are yyyy-mm-dd text. */
const KIND_OF: Record<string, CustomKind> = { TEXT: "text", TEXTAREA: "text", DATE: "text", SELECT: "choice", MULTI_SELECT: "multi", NUMBER: "number", CHECKBOX: "flag" };
const kindOf = (type: string): CustomKind => KIND_OF[type] ?? "text";

/** The module's active additional fields and how each keeps its value (to check and filter conditions). */
export async function customKindsOf(module: ViewModule): Promise<CustomKinds> {
  return Object.fromEntries((await customFieldsOf(module)).map((f) => [f.key, kindOf(f.type)]));
}

const named = (rows: { id: string; name: string }[]): Option[] => rows.map((r) => ({ value: r.id, label: r.name }));
const byName = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };

/** The pick lists the module's columns draw on. Inactive entries stay, so older views read as they were made. */
async function sources(module: ViewModule): Promise<Record<string, Option[]>> {
  const stageModule = module === "changes" ? "CHANGE" : "RELEASE";
  const stageLabel = module === "changes" ? CHANGE_STAGE_LABEL : RELEASE_STAGE_LABEL;
  const [statuses, priority, impact, urgency, risk, reason, category, subCategory, item, site, group, technician] = await Promise.all([
    db.stageStatus.findMany({ where: { module: stageModule }, orderBy: [{ stage: "asc" }, { sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, stage: true } }),
    db.priority.findMany(byName),
    db.impact.findMany(byName),
    db.urgency.findMany(byName),
    db.changeRisk.findMany(byName),
    db.changeReason.findMany(byName),
    db.category.findMany(byName),
    db.subCategory.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, category: { select: { name: true } } } }),
    db.item.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, subCategory: { select: { name: true } } } }),
    db.site.findMany(byName),
    db.technicianGroup.findMany(byName),
    db.user.findMany({ where: { userType: "TECHNICIAN" }, ...byName }),
  ]);
  // "Status « Stage", as the reference lists them: the same name can live in several stages.
  const status = statuses.map((s) => ({ value: s.id, label: `${s.name} « ${stageLabel[s.stage] ?? s.stage}` }));
  const shared: Record<string, Option[]> = {
    priority: named(priority),
    impact: named(impact),
    urgency: named(urgency),
    risk: named(risk),
    reason: named(reason),
    category: named(category),
    subCategory: subCategory.map((s) => ({ value: s.id, label: `${s.category.name} › ${s.name}` })),
    item: item.map((i) => ({ value: i.id, label: `${i.subCategory.name} › ${i.name}` })),
    site: named(site),
    group: named(group),
    technician: named(technician),
  };
  if (module === "changes") {
    const [changeType, changeTemplate, workflow, changeClosure] = await Promise.all([
      db.changeType.findMany(byName),
      db.changeTemplate.findMany(byName),
      db.changeWorkflow.findMany(byName),
      db.changeClosureCode.findMany(byName),
    ]);
    return { ...shared, changeStatus: status, changeType: named(changeType), changeTemplate: named(changeTemplate), workflow: named(workflow), changeClosure: named(changeClosure) };
  }
  const [releaseType, releaseTemplate, releaseClosure] = await Promise.all([db.releaseType.findMany(byName), db.releaseTemplate.findMany(byName), db.releaseClosureCode.findMany(byName)]);
  return { ...shared, releaseStatus: status, releaseType: named(releaseType), releaseTemplate: named(releaseTemplate), releaseClosure: named(releaseClosure) };
}

/** Every column the builder offers, with its choices; additional fields after the module's own. */
export async function builderFields(module: ViewModule): Promise<BuilderField[]> {
  const [src, custom] = await Promise.all([sources(module), customFieldsOf(module)]);
  const own = Object.entries(catalogueOf(module)).map(([key, f]): BuilderField => {
    switch (f.kind) {
      case "ref":
        return { key, label: f.label, kind: f.kind, nullable: f.nullable, options: src[f.source] ?? [] };
      case "choice":
      case "rule":
        return { key, label: f.label, kind: f.kind, options: f.options };
      case "text":
      case "date":
        return { key, label: f.label, kind: f.kind, nullable: f.nullable };
      case "flag":
        return { key, label: f.label, kind: f.kind };
    }
  });
  const extra = custom.map((c): BuilderField => {
    const customKind = kindOf(c.type);
    const choices =
      customKind === "choice" || customKind === "multi"
        ? parseOptions(c.options).map((o) => ({ value: o.key, label: o.label }))
        : customKind === "flag"
          ? [
              { value: "true", label: "Ticked" },
              { value: "false", label: "Not ticked" },
            ]
          : undefined;
    return { key: `cf.${c.key}`, label: c.label, kind: "custom", customKind, ...(choices ? { options: choices } : {}) };
  });
  return [...own, ...extra];
}
