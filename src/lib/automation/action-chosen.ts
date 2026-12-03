// Phase 292: the custom action editor offered active choices only (task and checklist templates,
// approvers, a timer's follow-up actions, the values a field update sets, a task's group and owner).
// A choice switched off since showed nothing picked; the lists then lost it as soon as the box was
// touched. This finds what a stored action already names, so its page can keep those listed. Pure.
import type { SettableField } from "@/lib/requests/rules";

/** The option list each settable request field takes its values from. */
export const SETTABLE_SOURCE: Record<SettableField, string> = {
  groupId: "group",
  technicianId: "technician",
  priorityId: "priority",
  statusId: "status",
  categoryId: "category",
  subCategoryId: "subCategory",
  itemId: "item",
  levelId: "level",
  impactId: "impact",
  urgencyId: "urgency",
  requestTypeId: "requestType",
  siteId: "site",
};

export type ChosenInAction = {
  taskTemplateIds: string[];
  checklistTemplateIds: string[];
  userIds: string[];
  actionIds: string[];
  /** Per option list ("group", "status"...), the values the action names. */
  fields: Record<string, string[]>;
};

const ids = (v: unknown): string[] => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && x.trim() !== "");

/**
 * Phase 293: what a stored business rule's actions name: the custom actions it runs and, per list,
 * the values it sets. Read loosely, so one odd action does not hide the others. Never throws.
 */
export function chosenInRuleActions(actions: unknown): { actionIds: string[]; fields: Record<string, string[]> } {
  const out: { actionIds: string[]; fields: Record<string, string[]> } = { actionIds: [], fields: {} };
  for (const a of Array.isArray(actions) ? actions : []) {
    if (!a || typeof a !== "object") continue;
    const { type, field, value, actionIds } = a as { type?: unknown; field?: unknown; value?: unknown; actionIds?: unknown };
    if (type === "custom") out.actionIds = [...new Set([...out.actionIds, ...ids(actionIds)])];
    else if (type === "set") {
      const source = SETTABLE_SOURCE[field as SettableField];
      if (source && ids(value).length) out.fields[source] = [...new Set([...(out.fields[source] ?? []), ...ids(value)])];
    }
  }
  return out;
}

/** What a stored action's settings name, by the list each choice comes from. Never throws on odd settings. */
export function chosenInAction(kind: string, config: unknown): ChosenInAction {
  const c = (config && typeof config === "object" && !Array.isArray(config) ? config : {}) as Record<string, unknown>;
  const out: ChosenInAction = { taskTemplateIds: [], checklistTemplateIds: [], userIds: [], actionIds: [], fields: {} };
  const add = (source: string | undefined, values: string[]) => {
    if (source && values.length) out.fields[source] = [...new Set([...(out.fields[source] ?? []), ...values])];
  };
  if (kind === "TASK") {
    out.taskTemplateIds = ids(c.templateId);
    add("group", ids(c.groupId));
    add("technician", ids(c.ownerId));
  } else if (kind === "CHECKLIST") {
    out.checklistTemplateIds = ids(c.templateId);
  } else if (kind === "APPROVAL") {
    out.userIds = [...new Set(ids(c.approverIds))];
  } else if (kind === "TIMER") {
    out.actionIds = [...new Set([...ids(c.onEnd), ...ids(c.onAbort)])];
  } else if (kind === "FIELD_UPDATE" && Array.isArray(c.set)) {
    for (const row of c.set) {
      if (!row || typeof row !== "object") continue;
      const { field, value } = row as { field?: unknown; value?: unknown };
      add(SETTABLE_SOURCE[field as SettableField], ids(value));
    }
  }
  return out;
}
