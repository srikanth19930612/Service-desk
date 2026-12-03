import { describe, expect, it } from "vitest";
import { chosenInAction, chosenInRuleActions, SETTABLE_SOURCE } from "./action-chosen";
import { SETTABLE_FIELDS } from "@/lib/requests/rules";

// Phase 292: what a stored custom action names, so its page keeps those choices listed.
describe("chosenInAction", () => {
  const none = { taskTemplateIds: [], checklistTemplateIds: [], userIds: [], actionIds: [], fields: {} };

  it("finds a task's template, group and owner", () => {
    expect(chosenInAction("TASK", { templateId: "t1", title: "x", groupId: "g1", ownerId: "u1", dueInHours: 4 })).toEqual({
      ...none,
      taskTemplateIds: ["t1"],
      fields: { group: ["g1"], technician: ["u1"] },
    });
    expect(chosenInAction("TASK", { templateId: "t1", groupId: null, ownerId: "" })).toEqual({ ...none, taskTemplateIds: ["t1"] });
  });

  it("finds a checklist's template, an approval's approvers and a timer's follow-up actions, once each", () => {
    expect(chosenInAction("CHECKLIST", { templateId: "c1" })).toEqual({ ...none, checklistTemplateIds: ["c1"] });
    expect(chosenInAction("APPROVAL", { approverIds: ["u1", "u2", "u1"], rule: "anyone" })).toEqual({ ...none, userIds: ["u1", "u2"] });
    expect(chosenInAction("TIMER", { onEnd: ["a1", "a2"], onAbort: ["a2", "a3"] })).toEqual({ ...none, actionIds: ["a1", "a2", "a3"] });
  });

  it("groups a field update's values by the list they come from", () => {
    expect(
      chosenInAction("FIELD_UPDATE", {
        set: [
          { field: "statusId", value: "s1" },
          { field: "groupId", value: "g1" },
          { field: "statusId", value: "s2" },
          { field: "priorityId", value: "" },
          { field: "nonsense", value: "x" },
          null,
        ],
      }).fields,
    ).toEqual({ status: ["s1", "s2"], group: ["g1"] });
  });

  it("names nothing for kinds without choices and for settings that do not read", () => {
    expect(chosenInAction("WEBHOOK", { url: "https://example.invalid", method: "POST" })).toEqual(none);
    expect(chosenInAction("NOTIFICATION", { to: ["technician"] })).toEqual(none);
    for (const odd of [null, undefined, "text", 7, [], { approverIds: "u1" }]) expect(chosenInAction("TIMER", odd)).toEqual(none);
    expect(chosenInAction("APPROVAL", { approverIds: [1, null, " ", "u9"] }).userIds).toEqual(["u9"]);
  });

  it("gives every settable field a list", () => {
    expect(Object.keys(SETTABLE_SOURCE).sort()).toEqual(Object.keys(SETTABLE_FIELDS).sort());
  });
});

// Phase 293: what a stored business rule's actions name, read one action at a time.
describe("chosenInRuleActions", () => {
  it("finds the custom actions run and the values set, by list, once each", () => {
    expect(
      chosenInRuleActions([
        { type: "set", field: "statusId", value: "s1" },
        { type: "custom", actionIds: ["a1", "a2"] },
        { type: "notify", to: ["technician"], subject: "x", body: "y" },
        { type: "set", field: "siteId", value: "site1" },
        { type: "custom", actionIds: ["a2", "a3"] },
        { type: "set", field: "statusId", value: "s1" },
        { type: "abort", message: "no" },
      ]),
    ).toEqual({ actionIds: ["a1", "a2", "a3"], fields: { status: ["s1"], site: ["site1"] } });
  });

  it("skips actions that do not read and keeps the ones that do", () => {
    expect(
      chosenInRuleActions([null, "junk", { type: "set", field: "nonsense", value: "x" }, { type: "set", field: "groupId", value: "" }, { type: "custom", actionIds: "a1" }, { type: "set", field: "groupId", value: "g1" }]),
    ).toEqual({ actionIds: ["a1"], fields: { group: ["g1"] } });
    for (const odd of [null, undefined, "text", {}, 7]) expect(chosenInRuleActions(odd)).toEqual({ actionIds: [], fields: {} });
  });
});
