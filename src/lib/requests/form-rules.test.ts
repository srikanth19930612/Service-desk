import { describe, expect, it } from "vitest";
import { baseState, effectiveConfig, evaluateFormRules, formRuleActionsForEditor, MAX_PASSES, rulesFor, toFormRule, type FormRule } from "./form-rules";

const rule = (name: string, conditions: FormRule["conditions"], actions: FormRule["actions"], extra: Partial<FormRule> = {}): FormRule => ({
  id: name,
  name,
  scope: "ALL",
  templateId: null,
  conditions,
  actions,
  ...extra,
});
const when = (field: string, value: string) => ({ match: "all" as const, conditions: [{ field: field as "categoryId", operator: "is" as const, value }] });

describe("evaluateFormRules", () => {
  it("shows, hides and requires fields when conditions hold, later rules winning", () => {
    const rules = [
      rule("hardware", when("categoryId", "hw"), [
        { type: "require", field: "cf.asset_tag" },
        { type: "hide", field: "impactDetails" },
      ]),
      rule("vip", when("priorityId", "p1"), [{ type: "show", field: "impactDetails" }]),
    ];
    const base = baseState({}, ["cf.asset_tag", "impactDetails"]);
    expect(evaluateFormRules(rules, { categoryId: "sw" }, base).state).toEqual({
      "cf.asset_tag": { hidden: false, required: false },
      impactDetails: { hidden: false, required: false },
    });
    const hw = evaluateFormRules(rules, { categoryId: "hw" }, base).state;
    expect(hw["cf.asset_tag"].required).toBe(true);
    expect(hw.impactDetails.hidden).toBe(true);
    expect(evaluateFormRules(rules, { categoryId: "hw", priorityId: "p1" }, base).state.impactDetails.hidden).toBe(false);
  });

  it("overrides the template and never leaves a hidden field mandatory", () => {
    const base = baseState({ description: { required: true } }, ["description"]);
    const out = evaluateFormRules([rule("r", null as never, [])], {}, base);
    expect(out.state.description.required).toBe(true);
    const hidden = evaluateFormRules([rule("h", when("kind", "INCIDENT"), [{ type: "hide", field: "description" }])], { kind: "INCIDENT" }, base);
    expect(hidden.state.description).toEqual({ hidden: true, required: false });
    expect(effectiveConfig({ description: { required: true } }, hidden.state)).toEqual({ description: { hidden: true, required: false } });
  });

  it("fills only empty fields, and a fill can trigger later rules", () => {
    const rules = [
      rule("prio", when("categoryId", "hw"), [{ type: "set", field: "priorityId", value: "p1" }]),
      rule("p1", when("priorityId", "p1"), [{ type: "require", field: "description" }]),
    ];
    const out = evaluateFormRules(rules, { categoryId: "hw" }, baseState({}, ["description", "priorityId"]));
    expect(out.filled).toEqual({ priorityId: "p1" });
    expect(out.state.description.required).toBe(true);
    const typed = evaluateFormRules(rules, { categoryId: "hw", priorityId: "p3" }, baseState({}, ["description"]));
    expect(typed.filled).toEqual({});
    expect(typed.values.priorityId).toBe("p3");
  });

  it("stops after a bounded number of passes even for long chains", () => {
    // Each rule fills the field the next one tests: a chain longer than the pass limit.
    const keys = ["levelId", "modeId", "impactId", "urgencyId", "priorityId", "groupId", "siteId", "itemId"];
    const rules = keys.slice(0, -1).map((k, i) => rule(`r${i}`, when(k, "x"), [{ type: "set", field: keys[i + 1], value: "x" }]));
    const out = evaluateFormRules([...rules].reverse(), { levelId: "x" }, {});
    expect(out.passes).toBeLessThanOrEqual(MAX_PASSES);
    expect(Object.keys(out.filled).length).toBeLessThan(keys.length - 1);
  });
});

describe("rule selection and parsing", () => {
  it("picks rules by kind and template, keeping order", () => {
    const rules = [
      rule("a", null, [], { scope: "INCIDENT" }),
      rule("b", null, [], { templateId: "t1" }),
      rule("c", null, [], { scope: "SERVICE_REQUEST" }),
    ];
    expect(rulesFor(rules, "INCIDENT", "t1").map((r) => r.name)).toEqual(["a", "b"]);
    expect(rulesFor(rules, "INCIDENT", "t2").map((r) => r.name)).toEqual(["a"]);
  });

  it("drops malformed actions and disables rules with malformed conditions", () => {
    const r = toFormRule({ id: "x", name: "x", scope: "ALL", templateId: null, conditions: { match: "all", conditions: [] }, actions: [{ type: "hide", field: "description" }, { type: "explode", field: "x" }, { type: "set", field: "cf.bad-key", value: "1" }] });
    expect(r.actions).toEqual([{ type: "hide", field: "description" }]);
    expect(toFormRule({ id: "y", name: "y", scope: "ALL", templateId: null, conditions: "nonsense", actions: [{ type: "hide", field: "description" }] }).actions).toEqual([]);
  });
});

// Phase 294: a form rule's stored actions read one by one for its editor, whatever its conditions.
describe("formRuleActionsForEditor", () => {
  it("gives the editor every action that reads and describes the rest", () => {
    const { actions, unreadable } = formRuleActionsForEditor([
      { type: "show", field: "description" },
      { type: "explode", field: "description" },
      { type: "set", field: "cf.os" },
      { type: "require", field: "Not A Field!" },
      { type: "set", field: "priorityId", value: "p1" },
    ]);
    expect(actions).toEqual([{ type: "show", field: "description" }, { type: "set", field: "priorityId", value: "p1" }]);
    expect(unreadable).toEqual(["explode description", "set cf.os", "require Not A Field!"]);
  });

  it("reads the actions even when the rule's conditions do not (toFormRule gives none then)", () => {
    const row = { id: "r", name: "r", scope: "ALL" as const, templateId: null, conditions: { match: "all", conditions: [{ field: "subject", operator: "gt", value: "abc" }] }, actions: [{ type: "hide", field: "description" }] };
    expect(toFormRule(row).actions).toEqual([]);
    expect(formRuleActionsForEditor(row.actions).actions).toEqual([{ type: "hide", field: "description" }]);
  });
});