import { describe, expect, it } from "vitest";
import { requesterHistory, requesterStatusName, type HistoryEntry } from "./portal-history";

const at = new Date("2026-10-30T10:00:00Z");
const entry = (action: string, changes: unknown = {}, actor: Partial<HistoryEntry> = {}): HistoryEntry => ({
  id: `${action}-${JSON.stringify(changes).length}`,
  action,
  actorType: "user",
  actorId: "tech",
  actor: { name: "Tess Tech" },
  createdAt: at,
  changes,
  ...actor,
});
const change = (field: string, label: string, from: string | null, to: string | null) => ({ field, label, from, to });
const ctx = {
  viewerId: "me",
  properties: ["status", "technician"] as const,
  showApprovals: false,
  statusName: (n: string) => (n === "On hold" ? "Waiting" : n),
};

describe("a request's history for its requester", () => {
  it("leaves out what requesters do not see", () => {
    const out = requesterHistory(
      [
        entry("comment.note"),
        entry("worklog.added"),
        entry("automation.ran"),
        entry("sla.escalated"),
        entry("request.linked"),
        entry("technician.emailed"),
        entry("approval.approved"),
      ],
      ctx,
    );
    expect(out).toEqual([]);
  });

  it("shows the requester's own escalations and how they ended (Phase 399), but never SLA escalations", () => {
    const out = requesterHistory([entry("request.escalated", { reason: "Slow" }, { actorId: "me" }), entry("request.escalation_handled", { note: "Done" }), entry("sla.escalated")], ctx);
    expect(out.map((e) => [e.who, e.what])).toEqual([
      ["You", "Escalated"],
      ["Tess Tech", "Escalation handled"],
    ]);
  });

  it("leaves out a technician's escalation and its end (Phase 400): it is internal", () => {
    expect(requesterHistory([entry("request.escalated_by_technician", { reason: "Stuck" }), entry("request.technician_escalation_handled", { note: "Done" })], ctx)).toEqual([]);
  });

  it("shows approval events only where the requester sees approvals", () => {
    expect(requesterHistory([entry("approval.approved")], { ...ctx, showApprovals: true }).map((e) => e.what)).toEqual(["Approved"]);
  });

  it("shows only changes to what the layout shows, with the portal's status names", () => {
    const [e] = requesterHistory(
      [
        entry("request.updated", {
          changes: [
            change("statusId", "Status", "Open", "On hold"),
            change("priorityId", "Priority", "Low", "High"),
            change("resolution", "Resolution", null, "Draft fix"),
            change("closureComments", "Closure comments", null, "x"),
            change("subject", "Subject", "Printer", "Printer jams"),
          ],
        }),
      ],
      ctx,
    );
    expect(e.changes).toEqual([change("statusId", "Status", "Open", "Waiting"), change("subject", "Subject", "Printer", "Printer jams")]);
  });

  it("drops an update with nothing left to show", () => {
    const out = requesterHistory([entry("request.updated", { changes: [change("resolution", "Resolution", null, "Draft")] }), entry("request.updated", {})], ctx);
    expect(out).toEqual([]);
  });

  it("names the viewer You and the system the service desk", () => {
    const out = requesterHistory(
      [
        entry("request.created", { sla: "Gold", rulesApplied: ["Route"] }, { actorId: "me", actor: { name: "Me" } }),
        entry("comment.reply", {}, { actorType: "system", actorId: null, actor: null }),
      ],
      ctx,
    );
    expect(out.map((e) => [e.who, e.what])).toEqual([
      ["You", "Request raised"],
      ["Service desk", "Reply from the service desk"],
    ]);
    // What the console notes about rules and SLAs stays out.
    expect(out[0].changes).toEqual([]);
  });
});

// Phase 336: moved here so the request's save names statuses on the portal's refusal the same way.
describe("requesterStatusName", () => {
  const name = requesterStatusName([
    { name: "On hold", systemKey: "onhold", statusType: "IN_PROGRESS", stopTimer: true },
    { name: "Resolved", systemKey: "resolved", statusType: "COMPLETED", stopTimer: false },
    { name: "Open", systemKey: "open", statusType: "IN_PROGRESS", stopTimer: false },
  ]);
  it("says Waiting for a paused status and keeps the others' names, Resolved included", () => {
    expect(name("On hold")).toBe("Waiting");
    expect(name("Resolved")).toBe("Resolved");
    expect(name("Open")).toBe("Open");
    expect(name("A status since removed")).toBe("A status since removed");
  });
});
