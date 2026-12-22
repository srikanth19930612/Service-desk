// Phase 399: a request's requester escalations read back from its history, for the portal tab.
import { describe, expect, it } from "vitest";
import { escalationRecords, type EscalationEntry } from "./escalation-history";

const at = (min: number) => new Date(Date.UTC(2026, 11, 22, 9, min));
const entry = (action: string, min: number, changes: object, actorId: string | null = "req", actorType = "user"): EscalationEntry => ({
  action,
  actorType,
  actorId,
  actor: actorId ? { name: actorId === "req" ? "Rita" : "Tom" } : null,
  createdAt: at(min),
  changes,
});

describe("escalationRecords", () => {
  it("pairs each escalation with how it ended, newest first, the viewer as you", () => {
    const records = escalationRecords(
      [
        entry("request.escalated", 30, { reason: "Still broken", to: "Ann" }),
        entry("request.escalated", 1, { reason: "Too slow", to: "Ann and the Desk group" }),
        entry("request.escalation_handled", 10, { note: "Called her" }, "tech"),
      ],
      "req",
    );
    expect(records).toEqual([
      { raisedAt: at(30), raisedBy: "you", reason: "Still broken", to: "Ann", handledAt: null, handledBy: null, note: null },
      { raisedAt: at(1), raisedBy: "you", reason: "Too slow", to: "Ann and the Desk group", handledAt: at(10), handledBy: "Tom", note: "Called her" },
    ]);
  });

  it("names others, ignores an ending with nothing open, and reads odd entries safely", () => {
    const records = escalationRecords(
      [entry("request.escalation_handled", 0, { note: "x" }, "tech"), entry("request.escalated", 5, {}, "req"), entry("request.escalation_handled", 6, {}, null, "system")],
      "someone else",
    );
    expect(records).toEqual([{ raisedAt: at(5), raisedBy: "Rita", reason: "", to: "", handledAt: at(6), handledBy: "Service desk", note: null }]);
  });
});
