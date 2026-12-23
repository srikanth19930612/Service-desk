// Phase 407: what the CMDB list's bulk changes and "Mark as CIs" may be asked, and what they answer.
import { describe, expect, it } from "vitest";
import { PAGE_SIZES } from "@/lib/list-table";
import { bulkIds, CiBulkSchema, ciBulkSummary, markNotes, markSummary, MAX_CI_BULK, ownerNotice } from "./bulk";

describe("the ids a form sends", () => {
  it("are kept once each, and only when they look like ids", () => {
    expect(bulkIds(["a1", "b2", "a1"])).toEqual(["a1", "b2"]);
    expect(bulkIds(["ok_1-x", "", "has space", "x".repeat(41), 7, null, undefined, {}, ["a"]])).toEqual(["ok_1-x"]);
    expect(bulkIds([])).toEqual([]);
  });

  it("may be a whole page of the list at its largest size", () => {
    expect(MAX_CI_BULK).toBe(100);
    for (const size of PAGE_SIZES) expect(size).toBeLessThanOrEqual(MAX_CI_BULK);
  });
});

describe("a bulk change", () => {
  it("is a CI type or a state, each with its value", () => {
    expect(CiBulkSchema.safeParse({ op: "type", ciTypeId: "t1", stateId: "" }).success).toBe(true);
    expect(CiBulkSchema.safeParse({ op: "state", ciTypeId: "", stateId: "s1" }).success).toBe(true);
    const noType = CiBulkSchema.safeParse({ op: "type", ciTypeId: "", stateId: "s1" });
    expect(noType.success).toBe(false);
    expect(noType.error?.issues[0]?.message).toBe("Choose a CI type.");
    const noState = CiBulkSchema.safeParse({ op: "state", ciTypeId: "t1", stateId: "" });
    expect(noState.error?.issues[0]?.message).toBe("Choose a state.");
    expect(CiBulkSchema.safeParse({ op: "owner", ownerId: "u1" }).success).toBe(false);
    expect(CiBulkSchema.safeParse({ op: "delete" }).success).toBe(false);
  });

  it("says what changed, what already had the value and what the person may not edit", () => {
    expect(ciBulkSummary("state", "Maintenance", { done: 3, unchanged: 0, skipped: 0 })).toBe("3 CIs now have the state Maintenance.");
    expect(ciBulkSummary("type", "Server CI", { done: 1, unchanged: 2, skipped: 0 })).toBe("1 CI now has the CI type Server CI. 2 already had it.");
    expect(ciBulkSummary("state", "Planned", { done: 2, unchanged: 1, skipped: 4 })).toBe("2 CIs now have the state Planned. 1 already had it. 4 not changed: you cannot edit them.");
    expect(ciBulkSummary("state", "Planned", { done: 0, unchanged: 0, skipped: 1 })).toBe("No CI changed. 1 not changed: you cannot edit it.");
  });
});

describe("Mark as CIs", () => {
  it("counts the assets added, those already in the CMDB and those outside the person's reach", () => {
    expect(markSummary({ added: 4, already: 0, skipped: 0, failed: [] })).toBe("4 added to the CMDB.");
    expect(markSummary({ added: 2, already: 1, skipped: 3, failed: [] })).toBe("2 added to the CMDB. 1 already in the CMDB. 3 not added: you cannot edit them.");
    expect(markSummary({ added: 0, already: 0, skipped: 1, failed: [] })).toBe("0 added to the CMDB. 1 not added: you cannot edit it.");
  });

  it("names the first five assets that failed, then how many more", () => {
    const failed = Array.from({ length: 7 }, (_, i) => ({ tag: `AST-${i + 1}`, reason: "That asset no longer exists." }));
    expect(markNotes({ added: 0, already: 0, skipped: 0, failed: failed.slice(0, 2) })).toEqual(["AST-1: That asset no longer exists.", "AST-2: That asset no longer exists."]);
    const notes = markNotes({ added: 0, already: 0, skipped: 0, failed });
    expect(notes).toHaveLength(6);
    expect(notes[5]).toBe("2 more could not be added.");
    expect(markNotes({ added: 1, already: 0, skipped: 0, failed: [] })).toEqual([]);
  });
});

describe("what an owner is told about a batch", () => {
  const a = { id: "c1", name: "Mail relay", type: "Application", line: "State: Operational → Maintenance" };
  const b = { id: "c2", name: "Pay db", type: "Database CI", line: "State: Planned → Maintenance" };

  it("reads as a single save does for one CI", () => {
    expect(ownerNotice([a], "Asha", "https://desk.example")).toEqual({
      entityId: "c1",
      values: { "ci.name": "Mail relay", "ci.type": "Application", "ci.changes": "State: Operational → Maintenance", "actor.name": "Asha" },
      link: { label: "Open the CI", url: "https://desk.example/cmdb/c1" },
    });
  });

  it("lists several CIs in one message, with a link to the list", () => {
    const n = ownerNotice([a, b], "Asha", "https://desk.example");
    expect(n.values["ci.name"]).toBe("Mail relay and 1 more");
    expect(n.values["ci.type"]).toBe("CIs");
    expect(n.values["ci.changes"]).toBe("Mail relay: State: Operational → Maintenance\nPay db: State: Planned → Maintenance");
    expect(n.link).toEqual({ label: "Open the CMDB", url: "https://desk.example/cmdb" });
    expect(n.entityId).toBe("c1");
  });
});
