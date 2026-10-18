import { describe, expect, it } from "vitest";
import { allowedTargets, checkMove, type Transition } from "./life-cycle";

const T = (from: string, to: string, extra: Partial<Transition> = {}): Transition => ({ fromStatusId: from, toStatusId: to, requiredFields: [], groupIds: [], onlyAssignee: false, ...extra });
const cycle = [T("open", "progress"), T("progress", "hold", { groupIds: ["l2"] }), T("progress", "resolved", { requiredFields: ["resolution", "categoryId"], onlyAssignee: true })];
const tech = { userId: "u1", groupIds: ["l1"] };

describe("request life cycles", () => {
  it("offers only the moves from the current status this person may make", () => {
    expect(allowedTargets(cycle, "open", tech, null)).toEqual(["open", "progress"]);
    // Not in group l2, not the assignee: only staying put.
    expect(allowedTargets(cycle, "progress", tech, "someone-else")).toEqual(["progress"]);
    expect(allowedTargets(cycle, "progress", { userId: "u1", groupIds: ["l2"] }, "u1")).toEqual(["progress", "hold", "resolved"]);
    // No cycle, or a status outside it: everything is open.
    expect(allowedTargets([], "open", tech, null)).toBeNull();
    expect(allowedTargets(cycle, "canceled", tech, null)).toBeNull();
  });

  it("rejects moves that are not listed, made by the wrong person, or missing fields", () => {
    expect(checkMove(cycle, "open", "resolved", tech, {})).toMatchObject({ ok: false, errors: { statusId: ["Not an allowed next status."] } });
    expect(checkMove(cycle, "progress", "resolved", tech, { technicianId: "u2" })).toMatchObject({ ok: false, message: "Only the assigned technician may make this change." });
    expect(checkMove(cycle, "progress", "hold", tech, {})).toMatchObject({ ok: false, message: "Only members of the allowed groups may make this change." });
    const missing = checkMove(cycle, "progress", "resolved", tech, { technicianId: "u1", resolution: "  ", categoryId: null });
    expect(missing).toMatchObject({ ok: false, errors: { resolution: [expect.any(String)], categoryId: [expect.any(String)] } });
    expect(checkMove(cycle, "progress", "resolved", tech, { technicianId: "u1", resolution: "Fixed", categoryId: "c" })).toEqual({ ok: true });
    expect(checkMove(cycle, "open", "open", tech, {})).toEqual({ ok: true });
    expect(checkMove(cycle, "canceled", "open", tech, {})).toEqual({ ok: true });
  });
});
