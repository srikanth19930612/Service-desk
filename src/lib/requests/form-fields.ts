// Request form fields that templates can pre-fill, hide or make mandatory.
// Subject and requester are always shown and always required.
import * as z from "zod";

export const TEMPLATE_FIELDS = [
  { key: "requestTypeId", label: "Request type", source: "requestType" },
  { key: "statusId", label: "Status", source: "status" },
  { key: "modeId", label: "Mode", source: "mode" },
  { key: "levelId", label: "Level", source: "level" },
  { key: "impactId", label: "Impact", source: "impact" },
  { key: "impactDetails", label: "Impact details", source: null },
  { key: "urgencyId", label: "Urgency", source: "urgency" },
  { key: "priorityId", label: "Priority", source: "priority" },
  { key: "siteId", label: "Site", source: "site" },
  { key: "groupId", label: "Group", source: "group" },
  { key: "technicianId", label: "Technician", source: "technician" },
  { key: "categoryId", label: "Category", source: "category" },
  { key: "subCategoryId", label: "Sub category", source: "subCategory" },
  { key: "itemId", label: "Item", source: "item" },
  { key: "description", label: "Description", source: null },
  { key: "emailsToNotify", label: "Emails to notify", source: null },
] as const;

export type TemplateFieldKey = (typeof TEMPLATE_FIELDS)[number]["key"];

export const FieldConfigSchema = z.record(z.string(), z.object({ hidden: z.boolean().optional(), required: z.boolean().optional() }));
export type FieldConfig = z.infer<typeof FieldConfigSchema>;

export const TemplateDefaultsSchema = z.record(z.string(), z.string());
export type TemplateDefaults = z.infer<typeof TemplateDefaultsSchema>;

export function parseFieldConfig(json: unknown): FieldConfig {
  const r = FieldConfigSchema.safeParse(json);
  return r.success ? r.data : {};
}
export function parseDefaults(json: unknown): TemplateDefaults {
  const r = TemplateDefaultsSchema.safeParse(json);
  return r.success ? r.data : {};
}

/** Field errors for fields the template marks as required but that are empty. */
export function missingRequired(config: FieldConfig, values: Record<string, unknown>) {
  const errors: Record<string, string[]> = {};
  for (const f of TEMPLATE_FIELDS) {
    const c = config[f.key];
    if (!c?.required || c.hidden) continue;
    const v = values[f.key];
    if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) errors[f.key] = ["Required."];
  }
  return errors;
}
