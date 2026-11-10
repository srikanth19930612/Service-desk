// Form rules for the problem, change and release forms (Setup > Form rules). Rules use the
// same engine as request form rules (src/lib/requests/form-rules.ts); only the fields they can
// test and act on, and the templates they can be limited to, differ per module. The browser
// applies them as people type (FormRulesRunner); the server actions apply them again on submit
// with checkModuleFormRules.
import type { FormRuleModule } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { recordFieldDefs } from "@/lib/record-fields";
import type { CriteriaField } from "@/lib/requests/criteria";
import { baseState, evaluateFormRules, ruleFields, toFormRule, type FormRule, type FormValues } from "@/lib/requests/form-rules";

export type ModuleKey = Exclude<FormRuleModule, "REQUEST">;
type RuleField = { key: string; label: string; source?: string };

const shared: RuleField[] = [
  { key: "description", label: "Description" },
  { key: "priorityId", label: "Priority", source: "priority" },
  { key: "impactId", label: "Impact", source: "impact" },
  { key: "urgencyId", label: "Urgency", source: "urgency" },
  { key: "siteId", label: "Site", source: "site" },
  { key: "groupId", label: "Group", source: "group" },
  { key: "categoryId", label: "Category", source: "category" },
  { key: "subCategoryId", label: "Sub category", source: "subCategory" },
  { key: "itemId", label: "Item", source: "item" },
  { key: "servicesAffected", label: "Services affected" },
];

/** Fields a rule can act on, per module (keys are the form's input names). */
export const MODULE_RULE_FIELDS: Record<ModuleKey, RuleField[]> = {
  PROBLEM: [
    ...shared,
    { key: "technicianId", label: "Technician", source: "technician" },
    { key: "reportedById", label: "Reported by" },
    { key: "dueAt", label: "Due by" },
    { key: "status", label: "Status" },
  ],
  CHANGE: [
    ...shared,
    { key: "changeTypeId", label: "Change type" },
    { key: "riskId", label: "Change risk" },
    { key: "reasonId", label: "Reason for change" },
    { key: "requesterId", label: "Change requester" },
    { key: "ownerId", label: "Change owner", source: "technician" },
    { key: "managerId", label: "Change manager", source: "technician" },
    { key: "implementerId", label: "Implementer", source: "technician" },
    { key: "reviewerId", label: "Reviewer", source: "technician" },
    { key: "approverId", label: "Change approver", source: "technician" },
    { key: "cabId", label: "CAB" },
    { key: "scheduledStart", label: "Scheduled start" },
    { key: "scheduledEnd", label: "Scheduled end" },
    { key: "downtimeStart", label: "Downtime start" },
    { key: "downtimeEnd", label: "Downtime end" },
    { key: "downtimeTypeId", label: "Downtime type" },
  ],
  RELEASE: [
    ...shared,
    { key: "typeId", label: "Release type" },
    { key: "riskId", label: "Risk" },
    { key: "reasonId", label: "Reason for change" },
    { key: "requesterId", label: "Release requester" },
    { key: "managerId", label: "Release manager", source: "technician" },
    { key: "engineerId", label: "Release engineer", source: "technician" },
    { key: "scheduledStart", label: "Scheduled start" },
    { key: "scheduledEnd", label: "Scheduled end" },
  ],
};

/** Request criteria fields that also exist on each module's form (conditions can test these). */
export const MODULE_CRITERIA_FIELDS: Record<ModuleKey, CriteriaField[]> = {
  PROBLEM: ["description", "priorityId", "impactId", "urgencyId", "siteId", "groupId", "technicianId", "categoryId", "subCategoryId", "itemId"],
  CHANGE: ["description", "priorityId", "impactId", "urgencyId", "siteId", "groupId", "categoryId", "subCategoryId", "itemId", "requesterId"],
  RELEASE: ["description", "priorityId", "impactId", "urgencyId", "siteId", "groupId", "categoryId", "subCategoryId", "itemId", "requesterId"],
};

export const MODULE_KEYS: ModuleKey[] = ["PROBLEM", "CHANGE", "RELEASE"];
export const MODULE_LABEL: Record<FormRuleModule, string> = { REQUEST: "Incident and service request", PROBLEM: "Problem", CHANGE: "Change", RELEASE: "Release" };
export const isModuleRuleField = (module: ModuleKey, key: string) => MODULE_RULE_FIELDS[module].some((f) => f.key === key) || /^cf\.[a-z][a-z0-9_]{0,39}$/.test(key);

/** The rules for one form: this module, the right template (or all), new and / or edit form. */
export async function moduleRulesFor(module: ModuleKey, templateId: string | null, isCreate: boolean): Promise<FormRule[]> {
  const rows = await db.formRule.findMany({
    where: { module, isActive: true, ...(isCreate ? { onCreate: true } : { onEdit: true }), OR: [{ moduleTemplateId: null }, ...(templateId ? [{ moduleTemplateId: templateId }] : [])] },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return rows.map(toFormRule);
}

const recordModule = { PROBLEM: "PROBLEM", CHANGE: "CHANGE", RELEASE: "RELEASE" } as const;

/** Rules and starting state for the browser runner on one form page. */
export async function moduleRulesForPage(module: ModuleKey, templateId: string | null, isCreate: boolean) {
  const rules = await moduleRulesFor(module, templateId, isCreate);
  const defs = await recordFieldDefs(recordModule[module]);
  const mandatory = new Set(defs.filter((d) => d.required).map((d) => `cf.${d.key}`));
  return { rules, base: baseState({}, ruleFields(rules), mandatory) };
}

const filledIn = (v: FormValues[string]) => !(v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0));

/**
 * Applies the rules to a submitted form: fill-ins are written into `formData` (empty fields
 * only) and mandatory fields that are still empty come back as field errors.
 */
export async function checkModuleFormRules(module: ModuleKey, templateId: string | null, isCreate: boolean, formData: FormData) {
  const rules = await moduleRulesFor(module, templateId, isCreate);
  if (!rules.length) return null;
  const values: FormValues = {};
  for (const key of new Set(formData.keys())) {
    const all = formData.getAll(key).map(String);
    values[key] = all.length > 1 ? all : all[0];
  }
  const { state, filled } = evaluateFormRules(rules, values, baseState({}, ruleFields(rules)));
  for (const [key, value] of Object.entries(filled)) formData.set(key, value);
  const errors: Record<string, string[]> = {};
  for (const [key, s] of Object.entries(state)) {
    if (s.required && !s.hidden && !filledIn(filled[key] ?? values[key])) errors[key] = ["Required."];
  }
  return Object.keys(errors).length ? errors : null;
}
