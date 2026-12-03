// Business rules: when a request is created, edited or deleted and matches a rule's
// criteria, apply its actions (set fields, send a notification, run custom actions, or abort
// the operation). Rules run in sortOrder; a matching rule without "cascade" stops further
// rules, and so does an abort.
import * as z from "zod";
import type { BusinessRule } from "@/generated/prisma/client";
import { describeStored } from "@/lib/describe-stored";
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
  /** Custom actions (Setup > Custom actions), run after the change is saved. */
  z.object({ type: z.literal("custom"), actionIds: z.array(z.string().min(1)).min(1).max(20) }),
  /** The reference's "Abort process execution": the create, edit or delete is refused with this message. */
  z.object({ type: z.literal("abort"), message: z.string().trim().min(1).max(500) }),
]);
export const RuleActionsSchema = z.array(RuleActionSchema).max(20);
export type RuleAction = z.infer<typeof RuleActionSchema>;

/**
 * Phase 294: a rule's stored actions read one by one for its editor. One action that no longer reads
 * (a field taken out, a value left empty) used to empty the editor, and a save then replaced them all;
 * the editor now gets those that read, and the others in words for a warning.
 */
export function ruleActionsForEditor(json: unknown): { actions: RuleAction[]; unreadable: string[] } {
  const actions: RuleAction[] = [];
  const unreadable: string[] = [];
  for (const a of (Array.isArray(json) ? json : []).slice(0, 20)) {
    const parsed = RuleActionSchema.safeParse(a);
    if (parsed.success) actions.push(parsed.data);
    else unreadable.push(describeStored(a, ["type", "field", "value", "actionIds", "to", "subject", "message"]));
  }
  return { actions, unreadable };
}

export type RuleOutcome = {
  /** Field values to apply. */
  set: Partial<Record<SettableField, string>>;
  notifications: Extract<RuleAction, { type: "notify" }>[];
  /** Names of the rules that matched (for history). */
  applied: string[];
  /** Custom actions to run once the change is saved, with the rule that asked for them. */
  custom: { rule: string; actionIds: string[] }[];
  /** Set when a matching rule aborts the operation. */
  abort?: { rule: string; message: string };
};

type RuleRow = Pick<BusinessRule, "name" | "criteria" | "actions" | "cascade" | "overrideExisting">;

/**
 * Evaluates rules against a request snapshot. `current` holds the request's present field
 * values so rules without "override" only fill empty fields. Pure: no database access.
 */
export function evaluateRules(rules: RuleRow[], subject: CriteriaSubject, current: Partial<Record<SettableField, string | null>>): RuleOutcome {
  const outcome: RuleOutcome = { set: {}, notifications: [], applied: [], custom: [] };
  // Later rules see the values earlier rules set.
  const working: CriteriaSubject = { ...subject };
  for (const rule of rules) {
    const criteria = parseCriteria(rule.criteria);
    const actions = RuleActionsSchema.safeParse(rule.actions);
    if (!criteria || !actions.success) continue; // malformed rule: skip, never crash
    if (!evaluateCriteria(criteria, working)) continue;

    outcome.applied.push(rule.name);
    // An abort wins: nothing else of this rule happens and no later rule runs.
    const abort = actions.data.find((a) => a.type === "abort");
    if (abort) {
      outcome.abort = { rule: rule.name, message: abort.message };
      break;
    }
    for (const action of actions.data) {
      if (action.type === "set") {
        const existing = outcome.set[action.field] ?? current[action.field];
        if (!rule.overrideExisting && existing) continue;
        outcome.set[action.field] = action.value;
        working[action.field] = action.value;
      } else if (action.type === "notify") {
        outcome.notifications.push(action);
      } else if (action.type === "custom") {
        outcome.custom.push({ rule: rule.name, actionIds: action.actionIds });
      }
    }
    if (!rule.cascade) break;
  }
  return outcome;
}
