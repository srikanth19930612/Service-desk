// What the change, release, problem and project lists' custom view builder offers: the columns (see
// custom-view-catalogues.ts) with each pick list's choices, and the additional fields. Server only.
import { CHANGE_STAGE_LABEL } from "@/lib/changes/stages";
import { catalogueOf, RECORD_FIELD_MODULE, type BuilderField, type ViewModule } from "@/lib/custom-view-catalogues";
import { currencyChoices, currencyName } from "@/lib/currencies";
import { db } from "@/lib/db";
import type { CustomKind, CustomKinds, Option } from "@/lib/record-criteria";
import { RELEASE_STAGE_LABEL } from "@/lib/releases/stages";
import { parseOptions } from "@/lib/requests/custom-fields";

export { CHANGE_CRITERIA, PROBLEM_CRITERIA, PROJECT_CRITERIA, PURCHASE_CRITERIA, RELEASE_CRITERIA, catalogueOf, isViewModule, type BuilderField, type ViewModule } from "@/lib/custom-view-catalogues";

/** Additional fields of the module that conditions can test (active ones). */
async function customFieldsOf(module: ViewModule) {
  return db.recordField.findMany({
    where: { module: RECORD_FIELD_MODULE[module], isActive: true },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }],
    select: { key: true, label: true, type: true, options: true },
  });
}

/** How a field type keeps its value (the shared custom field parser): dates are yyyy-mm-dd text, compared as days (Phase 264). */
const KIND_OF: Record<string, CustomKind> = { TEXT: "text", TEXTAREA: "text", DATE: "date", SELECT: "choice", MULTI_SELECT: "multi", NUMBER: "number", CHECKBOX: "flag" };
const kindOf = (type: string): CustomKind => KIND_OF[type] ?? "text";

/** The module's active additional fields and how each keeps its value (to check and filter conditions). */
export async function customKindsOf(module: ViewModule): Promise<CustomKinds> {
  return Object.fromEntries((await customFieldsOf(module)).map((f) => [f.key, kindOf(f.type)]));
}

const named = (rows: { id: string; name: string }[]): Option[] => rows.map((r) => ({ value: r.id, label: r.name }));
const byName = { orderBy: { name: "asc" as const }, select: { id: true, name: true } };

/** A stage-based module's statuses as "Status « Stage", as the reference lists them: the same name can live in several stages. */
async function stageStatuses(module: "CHANGE" | "RELEASE"): Promise<Option[]> {
  const label = module === "CHANGE" ? CHANGE_STAGE_LABEL : RELEASE_STAGE_LABEL;
  const rows = await db.stageStatus.findMany({ where: { module }, orderBy: [{ stage: "asc" }, { sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, stage: true } });
  return rows.map((s) => ({ value: s.id, label: `${s.name} « ${label[s.stage] ?? s.stage}` }));
}

/** The pick lists the module's columns draw on. Inactive entries stay, so older views read as they were made. */
async function sources(module: ViewModule): Promise<Record<string, Option[]>> {
  const [priority, impact, urgency, risk, reason, category, subCategory, item, site, group, technician] = await Promise.all([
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
  switch (module) {
    case "changes": {
      const [changeStatus, changeType, changeTemplate, workflow, changeClosure] = await Promise.all([
        stageStatuses("CHANGE"),
        db.changeType.findMany(byName),
        db.changeTemplate.findMany(byName),
        db.changeWorkflow.findMany(byName),
        db.changeClosureCode.findMany(byName),
      ]);
      return { ...shared, changeStatus, changeType: named(changeType), changeTemplate: named(changeTemplate), workflow: named(workflow), changeClosure: named(changeClosure) };
    }
    case "releases": {
      const [releaseStatus, releaseType, releaseTemplate, releaseClosure] = await Promise.all([
        stageStatuses("RELEASE"),
        db.releaseType.findMany(byName),
        db.releaseTemplate.findMany(byName),
        db.releaseClosureCode.findMany(byName),
      ]);
      return { ...shared, releaseStatus, releaseType: named(releaseType), releaseTemplate: named(releaseTemplate), releaseClosure: named(releaseClosure) };
    }
    case "problems": {
      // The problem status and approval status are fixed lists in the catalogue itself.
      const [problemTemplate, problemLifeCycle, problemClosure] = await Promise.all([db.problemTemplate.findMany(byName), db.problemLifeCycle.findMany(byName), db.problemClosureCode.findMany(byName)]);
      return { ...shared, problemTemplate: named(problemTemplate), problemLifeCycle: named(problemLifeCycle), problemClosure: named(problemClosure) };
    }
    case "projects": {
      // Project statuses in the order Setup lists them.
      const [projectStatus, projectType, projectTemplate, department] = await Promise.all([
        db.projectStatus.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
        db.projectType.findMany(byName),
        db.projectTemplate.findMany(byName),
        db.department.findMany(byName),
      ]);
      return { ...shared, projectStatus: named(projectStatus), projectType: named(projectType), projectTemplate: named(projectTemplate), department: named(department) };
    }
    case "purchases": {
      // The order status is a fixed list in the catalogue itself. Phase 225: the listed currencies by
      // their code (an order in the base currency keeps none, which "is empty" finds).
      const [vendor, costCenter, glCode, currencies] = await Promise.all([db.vendor.findMany(byName), db.costCenter.findMany(byName), db.glCode.findMany(byName), currencyChoices()]);
      const currency = currencies.list.map((c) => ({ value: c.code, label: `${c.code} · ${currencyName(c.code)}` }));
      return { ...shared, vendor: named(vendor), costCenter: named(costCenter), glCode: named(glCode), currency };
    }
  }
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
      case "number":
        return { key, label: f.label, kind: f.kind, nullable: f.nullable, integer: f.integer };
      case "worked":
        return { key, label: f.label, kind: f.kind, nullable: f.nullable === true };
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
