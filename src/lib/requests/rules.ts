// Business rules: when a request is created or edited and matches a rule's criteria,
// apply its actions (set fields, send a notification). Rules run in sortOrder; a matching
// rule without "cascade" stops further rules.
import * as z from "zod";
import type { BusinessRule } from "@/generated/prisma/client";
import { evaluateCriteria, parseCriteria, type CriteriaSubject } from "./criteria";

/** Fields a rule may set. Values are record ids. */
export const SETTABLE_FIELDS = {
  groupId: "Group",
  technicianId: "Technician",
  priorityId: "Priority",
  statusId: "Status",
  categoryId: "Category",
  subCategoryId: "Sub category",
  itemId: "Item",
  levelId: "Level",
  impactId: "Impact",
  urgencyId: "Urgency",
  requestTypeId: "Request type",
  siteId: "Site",
} as const;
export type SettableField = keyof typeof SETTABLE_FIELDS;

export const RuleActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("set"),
    field: z.enum(Object.keys(SETTABLE_FIELDS) as [SettableField, ...SettableField[]]),
    value: z.string().min(1),
  }),
  z.object({
    type: z.literal("notify"),
    /** User ids and/or email addresses. "technician", "group" and "requester" are also accepted. */
    to: z.array(z.string().min(1)).min(1),
    subject: z.string().min(1).max(300),
    body: z.string().min(1).max(5000),
  }),
]);
export const RuleActionsSchema = z.array(RuleActionSchema).max(20);
export type RuleAction = z.infer<typeof RuleActionSchema>;

export type RuleOutcome = {
  /** Field values to apply. */
  set: Partial<Record<SettableField, string>>;
  notifications: Extract<RuleAction, { type: "notify" }>[];
  /** Names of the rules that matched (for history). */
  applied: string[];
};

type RuleRow = Pick<BusinessRule, "name" | "criteria" | "actions" | "cascade" | "overrideExisting">;

/**
 * Evaluates rules against a request snapshot. `current` holds the request's present field
 * values so rules without "override" only fill empty fields. Pure: no database access.
 */
export function evaluateRules(rules: RuleRow[], subject: CriteriaSubject, current: Partial<Record<SettableField, string | null>>): RuleOutcome {
  const outcome: RuleOutcome = { set: {}, notifications: [], applied: [] };
  // Later rules see the values earlier rules set.
  const working: CriteriaSubject = { ...subject };
  for (const rule of rules) {
    const criteria = parseCriteria(rule.criteria);
    const actions = RuleActionsSchema.safeParse(rule.actions);
    if (!criteria || !actions.success) continue; // malformed rule: skip, never crash
    if (!evaluateCriteria(criteria, working)) continue;

    outcome.applied.push(rule.name);
    for (const action of actions.data) {
      if (action.type === "set") {
        const existing = outcome.set[action.field] ?? current[action.field];
        if (!rule.overrideExisting && existing) continue;
        outcome.set[action.field] = action.value;
        working[action.field] = action.value;
      } else {
        outcome.notifications.push(action);
      }
    }
    if (!rule.cascade) break;
  }
  return outcome;
}
