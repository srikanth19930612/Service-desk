// Form rules for one request form page, ready for the browser runner.
import { db } from "@/lib/db";
import type { CustomFieldDef } from "./custom-fields";
import type { FieldConfig } from "./form-fields";
import { baseState, ruleFields, rulesFor } from "./form-rules";
import { loadFormRules } from "./service";

export async function formRulesForPage(kind: "INCIDENT" | "SERVICE_REQUEST", templateId: string | null, config: FieldConfig, defs: CustomFieldDef[]) {
  const rules = rulesFor(await loadFormRules(db), kind, templateId);
  const mandatory = new Set(defs.filter((d) => d.required).map((d) => `cf.${d.key}`));
  return { rules, base: baseState(config, ruleFields(rules), mandatory) };
}
