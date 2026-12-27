import { describe, expect, it } from "vitest";
import { isVisibleTo, parseVisibility, readAnswers, resolveApprovers, withUnaskedAnswers, type Question } from "./catalog";

// Phase 281: the answers to save keep those to questions no longer on the template.
describe("withUnaskedAnswers", () => {
  const questions: Question[] = [
    { id: "model", label: "Model", type: "TEXT", required: false },
    { id: "why", label: "Justification", type: "TEXT", required: false },
  ];
  const stored = [
    { id: "model", label: "Model", value: "Small" },
    { id: "old", label: "Cost centre", value: "CC-9" },
    { id: "why", label: "Justification", value: "New starter" },
  ];

  it("keeps the stored answers to questions no longer asked, after the answers given", () => {
    expect(withUnaskedAnswers(stored, [{ id: "model", label: "Model", value: "Large" }], questions)).toEqual([
      { id: "model", label: "Model", value: "Large" },
      { id: "old", label: "Cost centre", value: "CC-9" },
    ]);
  });

  it("drops an answer to a question still asked and left empty", () => {
    expect(withUnaskedAnswers(stored, [], questions)).toEqual([{ id: "old", label: "Cost centre", value: "CC-9" }]);
  });

  it("ignores stored values that are not answers, and repeats", () => {
    const odd = [null, "x", { id: "old" }, { id: "old", label: "A", value: "1" }, { id: "old", label: "A", value: "2" }];
    expect(withUnaskedAnswers(odd, [], questions)).toEqual([{ id: "old", label: "A", value: "1" }]);
    expect(withUnaskedAnswers(null, [], questions)).toEqual([]);
    expect(withUnaskedAnswers({ id: "old" }, [], questions)).toEqual([]);
  });
});

const form = (entries: [string, string][]) => {
  const fd = new FormData();
  for (const [k, v] of entries) fd.append(k, v);
  return fd;
};

describe("readAnswers", () => {
  const questions: Question[] = [
    { id: "laptop", label: "Laptop model", type: "SELECT", required: true, options: ["Standard", "Developer"] },
    { id: "start", label: "Start date", type: "DATE", required: true },
    { id: "apps", label: "Applications", type: "MULTI", required: false, options: ["Office", "VPN", "CRM"] },
    { id: "monitor", label: "Extra monitor?", type: "YES_NO", required: false },
  ];

  it("collects answers in question order", () => {
    const { answers, errors } = readAnswers(
      questions,
      form([["q_laptop", "Developer"], ["q_start", "2026-11-02"], ["q_apps", "Office"], ["q_apps", "VPN"], ["q_monitor", "yes"]]),
    );
    expect(errors).toEqual({});
    expect(answers.map((a) => a.value)).toEqual(["Developer", "2026-11-02", "Office, VPN", "Yes"]);
  });

  it("flags missing required answers and values outside the list", () => {
    const { errors } = readAnswers(questions, form([["q_laptop", "Gaming rig"]]));
    expect(errors.q_laptop).toEqual(["Pick from the list."]);
    expect(errors.q_start).toEqual(["Required."]);
  });
});

describe("isVisibleTo", () => {
  const user = { siteId: "s1", departmentId: "d1", customerId: "c1", userGroupIds: ["g1"] };
  const none = { userGroupIds: [], siteIds: [], departmentIds: [], customerIds: [] };
  it("shows templates without restrictions to everyone", () => {
    expect(isVisibleTo(none, user)).toBe(true);
    expect(isVisibleTo(none, { ...user, customerId: null })).toBe(true);
  });
  it("matches any listed group, site or department", () => {
    expect(isVisibleTo({ ...none, userGroupIds: ["g2"], siteIds: ["s1"] }, user)).toBe(true);
    expect(isVisibleTo({ ...none, userGroupIds: ["g2"], siteIds: ["s9"], departmentIds: ["d9"] }, user)).toBe(false);
  });
  it("limits a form to the people of a customer (Phase 500)", () => {
    expect(isVisibleTo({ ...none, customerIds: ["c1"] }, user)).toBe(true);
    expect(isVisibleTo({ ...none, customerIds: ["c2"] }, user)).toBe(false);
    expect(isVisibleTo({ ...none, customerIds: ["c2"] }, { ...user, customerId: null })).toBe(false);
    // Saved before there were customers: read as no customer named.
    expect(parseVisibility({ siteIds: ["s1"] }).customerIds).toEqual([]);
  });
});

describe("resolveApprovers", () => {
  const active = new Set(["mgr", "head", "cfo"]);
  it("maps rules to people and drops stages nobody can approve", () => {
    const stages = resolveApprovers(
      [
        { approvers: [{ type: "manager" }, { type: "department_head" }] },
        { approvers: [{ type: "manager" }] },
        { approvers: [{ type: "user", userId: "cfo" }, { type: "user", userId: "gone" }] },
      ],
      { id: "req", reportingToId: "mgr", departmentHeadId: null },
      active,
    );
    expect(stages).toEqual([["mgr"], ["mgr"], ["cfo"]]);
  });
  it("returns no stages when no approver can be found", () => {
    expect(resolveApprovers([{ approvers: [{ type: "manager" }] }], { id: "r", reportingToId: null, departmentHeadId: null }, active)).toEqual([]);
  });
});
