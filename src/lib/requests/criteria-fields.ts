// Additional fields in conditions (SLAs, business rules, auto-assign, form rules): what the
// editors offer, and the check that saved conditions only name fields that exist.
import type { CriteriaCustomField } from "@/components/criteria-editor";
import { db } from "@/lib/db";
import { customFieldsIn, type Criteria } from "./criteria";
import { parseOptions } from "./custom-fields";

export async function criteriaCustomFields(): Promise<CriteriaCustomField[]> {
  const defs = await db.customField.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { label: "asc" }] });
  return defs.map((d) => ({
    key: d.key,
    label: d.label,
    // Phase 224: a number field takes the comparisons; Phase 264: a date field compares days.
    ...(d.type === "NUMBER" ? { number: true } : {}),
    ...(d.type === "DATE" ? { date: true } : {}),
    choices:
      d.type === "SELECT" || d.type === "MULTI_SELECT"
        ? parseOptions(d.options).map((o) => ({ value: o.key, label: o.label }))
        : d.type === "CHECKBOX"
          ? [{ value: "true", label: "Ticked" }]
          : undefined,
  }));
}

/** A form error when the criteria name additional fields that do not exist (or are inactive). */
export async function unknownCustomFieldError(criteria: Criteria | null | undefined): Promise<string | null> {
  const keys = customFieldsIn(criteria);
  if (keys.length === 0) return null;
  const found = await db.customField.findMany({ where: { key: { in: keys }, isActive: true }, select: { key: true } });
  const missing = keys.filter((k) => !found.some((f) => f.key === k));
  return missing.length ? `A condition names an additional field that does not exist or is inactive: ${missing.join(", ")}.` : null;
}

export { customSubject } from "./custom-fields";
