import { describe, expect, it } from "vitest";
import { isVisibleTo, readAnswers, resolveApprovers, type Question } from "./catalog";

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
  const user = { siteId: "s1", departmentId: "d1", userGroupIds: ["g1"] };
  it("shows templates without restrictions to everyone", () => {
    expect(isVisibleTo({ userGroupIds: [], siteIds: [], departmentIds: [] }, user)).toBe(true);
  });
  it("matches any listed group, site or department", () => {
    expect(isVisibleTo({ userGroupIds: ["g2"], siteIds: ["s1"], departmentIds: [] }, user)).toBe(true);
    expect(isVisibleTo({ userGroupIds: ["g2"], siteIds: ["s9"], departmentIds: ["d9"] }, user)).toBe(false);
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
