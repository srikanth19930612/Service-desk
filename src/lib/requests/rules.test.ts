import { describe, expect, it } from "vitest";
import { evaluateRules, ruleActionsForEditor } from "./rules";

const rule = (over: Partial<Parameters<typeof evaluateRules>[0][number]> = {}) => ({
  name: "Printers to hardware",
  criteria: { match: "all", conditions: [{ field: "subject", operator: "contains", value: "printer" }] },
  actions: [{ type: "set", field: "groupId", value: "g_hw" }],
  cascade: false,
  overrideExisting: false,
  ...over,
});

describe("evaluateRules", () => {
  it("applies set actions when criteria match", () => {
    const out = evaluateRules([rule()], { subject: "Printer offline" }, {});
    expect(out.set).toEqual({ groupId: "g_hw" });
    expect(out.applied).toEqual(["Printers to hardware"]);
  });

  it("does nothing when criteria do not match", () => {
    expect(evaluateRules([rule()], { subject: "VPN down" }, {}).applied).toEqual([]);
  });

  it("does not overwrite a filled field unless override is on", () => {
    expect(evaluateRules([rule()], { subject: "printer" }, { groupId: "g_net" }).set).toEqual({});
    expect(evaluateRules([rule({ overrideExisting: true })], { subject: "printer" }, { groupId: "g_net" }).set).toEqual({ groupId: "g_hw" });
  });

  it("stops after the first match unless cascade is on", () => {
    const second = rule({ name: "Second", actions: [{ type: "set", field: "priorityId", value: "p1" }] });
    expect(evaluateRules([rule(), second], { subject: "printer" }, {}).applied).toEqual(["Printers to hardware"]);
    expect(evaluateRules([rule({ cascade: true }), second], { subject: "printer" }, {}).applied).toEqual(["Printers to hardware", "Second"]);
  });

  it("lets later rules see values set by earlier rules", () => {
    const byGroup = rule({
      name: "Hardware is high",
      criteria: { match: "all", conditions: [{ field: "groupId", operator: "is", value: "g_hw" }] },
      actions: [{ type: "set", field: "priorityId", value: "p_high" }],
    });
    const out = evaluateRules([rule({ cascade: true }), byGroup], { subject: "printer" }, {});
    expect(out.set).toEqual({ groupId: "g_hw", priorityId: "p_high" });
  });

  it("collects notifications and skips malformed rules", () => {
    const broken = rule({ name: "Broken", actions: [{ type: "explode" }] as never, cascade: true });
    const notify = rule({ name: "Notify", actions: [{ type: "notify", to: ["boss@example.com"], subject: "Hi", body: "Body" }] });
    const out = evaluateRules([broken, notify], { subject: "printer" }, {});
    expect(out.applied).toEqual(["Notify"]);
    expect(out.notifications).toHaveLength(1);
  });

  it("stops at an abort, with its message, and runs no later rule", () => {
    const stop = rule({ name: "Stop", cascade: true, actions: [{ type: "set", field: "priorityId", value: "p1" }, { type: "abort", message: "Not by email." }] });
    const later = rule({ name: "Later" });
    const out = evaluateRules([stop, later], { subject: "printer" }, {});
    expect(out.abort).toEqual({ rule: "Stop", message: "Not by email." });
    expect(out.set).toEqual({});
    expect(out.applied).toEqual(["Stop"]);
  });

  it("collects custom actions with the rule that asked for them", () => {
    const out = evaluateRules([rule({ actions: [{ type: "custom", actionIds: ["a1", "a2"] }] })], { subject: "printer" }, {});
    expect(out.custom).toEqual([{ rule: "Printers to hardware", actionIds: ["a1", "a2"] }]);
  });
});

// Phase 294: a rule's stored actions read one by one for its editor.
describe("ruleActionsForEditor", () => {
  it("gives the editor every action that reads and describes the rest", () => {
    const { actions, unreadable } = ruleActionsForEditor([
      { type: "set", field: "statusId", value: "s1" },
      { type: "set", field: "removedField", value: "x" },
      { type: "custom", actionIds: [] },
      "junk",
      { type: "abort", message: "No." },
    ]);
    expect(actions).toEqual([{ type: "set", field: "statusId", value: "s1" }, { type: "abort", message: "No." }]);
    expect(unreadable).toEqual(["set removedField x", "custom", "junk"]);
  });

  it("reads nothing stored as no actions", () => {
    for (const odd of [null, undefined, {}, "x"]) expect(ruleActionsForEditor(odd)).toEqual({ actions: [], unreadable: [] });
  });
});