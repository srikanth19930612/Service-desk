// Phase 185: the project Members tab's bulk actions, their messages, and the owners offered.
import { describe, expect, it } from "vitest";
import { isMemberOp, MEMBER_OPS, memberBulkMessage, memberStatusLabel, ownerOptions } from "./projects/member-list";

describe("the Members tab's bulk actions", () => {
  it("are the reference's", () => {
    expect(MEMBER_OPS).toEqual(["delete", "role", "status"]);
    expect(isMemberOp("status")).toBe(true);
    expect(isMemberOp("promote")).toBe(false);
    expect(memberStatusLabel(true)).toBe("Active");
    expect(memberStatusLabel(false)).toBe("Inactive");
  });

  it("say how many were done, and why the others were not", () => {
    expect(memberBulkMessage("delete", 2, 0)).toBe("2 member(s) removed.");
    expect(memberBulkMessage("delete", 1, 1, "The project manager stays a member.")).toBe("1 member(s) removed. 1 could not be removed: The project manager stays a member.");
    expect(memberBulkMessage("role", 3, 0)).toBe("3 member(s) given the role.");
    expect(memberBulkMessage("role", 0, 1, "Choose an active role.")).toBe("0 member(s) given the role. 1 could not be given it: Choose an active role.");
    expect(memberBulkMessage("status", 1, 1)).toBe("1 member(s) updated. 1 could not be updated.");
  });
});

describe("the owners offered on the project's forms", () => {
  it("are the active members first, then those on the bench, marked", () => {
    const m = (name: string, isActive: boolean) => ({ isActive, user: { id: name.toLowerCase(), name } });
    expect(ownerOptions([m("Ana", false), m("Ben", true), m("Cy", true)])).toEqual([
      { value: "ben", label: "Ben" },
      { value: "cy", label: "Cy" },
      { value: "ana", label: "Ana (inactive)" },
    ]);
    expect(ownerOptions([])).toEqual([]);
  });
});
