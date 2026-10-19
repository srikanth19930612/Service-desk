// Runs the problem / change / release form rules in the browser for one form (Setup > Form rules).
import { FormRulesRunner } from "@/components/form-rules-runner";
import { moduleRulesForPage, type ModuleKey } from "@/lib/form-rule-modules";

export async function ModuleFormRules({ module, templateId, isCreate }: { module: ModuleKey; templateId: string | null; isCreate: boolean }) {
  const { rules, base } = await moduleRulesForPage(module, templateId, isCreate);
  return rules.length ? <FormRulesRunner rules={rules} base={base} /> : null;
}
