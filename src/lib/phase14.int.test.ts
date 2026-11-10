import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { portalVisibleWhere } from "@/lib/portal";
import { ReportConfigSchema } from "@/lib/reports/config";
import { EMPTY, runReport } from "@/lib/reports/run";
import { oneRequestWhere, requestWhereFor } from "@/lib/requests/scope";
import { createRequest } from "@/lib/requests/service";
import { shareRequest, unshareRequest } from "@/lib/requests/shares";

const MARK = "@p14.int.test";
let ownerTech: CurrentUser;
let otherTech: CurrentUser;
let requesterId: string;
let colleagueId: string;

const tech = (id: string, scope: "ALL" | "OWN"): CurrentUser => ({
  id,
  email: `x${MARK}`,
  name: "x",
  userType: "TECHNICIAN",
  siteId: null,
  groupIds: [],
  siteIds: [],
  grants: (["view", "edit"] as const).map((action) => ({ module: "requests", action, scope })).concat([{ module: "reports", action: "view", scope }]),
});

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

beforeAll(async () => {
  await cleanup();
  const mk = (k: string, userType: "TECHNICIAN" | "REQUESTER") => db.user.create({ data: { email: `${k}${MARK}`, name: `P14 ${k}`, userType } });
  const [a, b, r, c] = await Promise.all([mk("owner", "TECHNICIAN"), mk("other", "TECHNICIAN"), mk("req", "REQUESTER"), mk("colleague", "REQUESTER")]);
  ownerTech = tech(a.id, "OWN");
  otherTech = tech(b.id, "OWN");
  requesterId = r.id;
  colleagueId = c.id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("sharing requests", () => {
  it("lets the people shared with read, but not act, until it is unshared", async () => {
    const actor = { id: ownerTech.id, name: "P14 owner", type: "user" as const };
    const r = await createRequest({ kind: "INCIDENT", subject: "P14 shared request", requesterId, technicianId: ownerTech.id }, actor, { source: "console" });
    const sees = async (u: CurrentUser, action: string) => (await db.request.count({ where: oneRequestWhere(u, action, r.id)! })) > 0;
    const portalSees = async (userId: string) => (await db.request.count({ where: { AND: [await portalVisibleWhere(userId), { id: r.id }] } })) > 0;

    expect(await sees(otherTech, "view")).toBe(false);
    expect(await portalSees(colleagueId)).toBe(false);
    await shareRequest(r.id, otherTech.id, actor);
    await shareRequest(r.id, colleagueId, actor);
    await shareRequest(r.id, colleagueId, actor); // twice is fine
    await expect(shareRequest(r.id, requesterId, actor)).rejects.toThrow(/requester/);

    expect(await sees(otherTech, "view")).toBe(true);
    expect(await sees(otherTech, "edit")).toBe(false);
    expect(await portalSees(colleagueId)).toBe(true);
    expect(await db.request.count({ where: { AND: [requestWhereFor(otherTech, "view")!, { shares: { some: { userId: otherTech.id } } }] } })).toBe(1);
    expect(await db.emailMessage.count({ where: { entityType: "Request", entityId: r.id, subject: { contains: "Shared with you" } } })).toBe(2);
    expect(await db.auditLog.count({ where: { entityId: r.id, action: "request.shared" } })).toBe(2);

    await unshareRequest(r.id, otherTech.id, actor);
    expect(await sees(otherTech, "view")).toBe(false);
  });
});

describe("report drill-down", () => {
  it("lists exactly the records counted in a summary row, within the viewer's scope", async () => {
    const actor = { id: ownerTech.id, name: "P14 owner", type: "user" as const };
    const high = await db.priority.findUniqueOrThrow({ where: { name: "High" } });
    await createRequest({ kind: "INCIDENT", subject: "P14 drill high", requesterId, technicianId: ownerTech.id, priorityId: high.id }, actor, { source: "console" });
    const none = await createRequest({ kind: "INCIDENT", subject: "P14 drill none", requesterId, technicianId: ownerTech.id }, actor, { source: "console" });
    // Desk rules may give new requests a default priority; this one must have none.
    await db.request.update({ where: { id: none.id }, data: { priorityId: null } });
    const base = ReportConfigSchema.parse({ dataset: "requests", type: "summary", groupBy: "priority", period: "all" });

    const summary = await runReport(base, ownerTech);
    if (!summary.ok || summary.result.kind !== "summary") throw new Error("summary failed");
    const highRow = summary.result.rows.find((x) => x.key === high.id)!;

    const drilled = await runReport({ ...base, drill: [{ group: "priority", key: high.id }] }, ownerTech);
    if (!drilled.ok || drilled.result.kind !== "tabular") throw new Error("drill failed");
    expect(drilled.result.total).toBe(highRow.value);
    expect(drilled.result.rows.some((x) => x.cells.includes("P14 drill high"))).toBe(true);
    expect(drilled.result.rows.some((x) => x.cells.includes("P14 drill none"))).toBe(false);

    const empty = await runReport({ ...base, drill: [{ group: "priority", key: EMPTY }] }, ownerTech);
    if (!empty.ok || empty.result.kind !== "tabular") throw new Error("drill failed");
    expect(empty.result.rows.some((x) => x.cells.includes("P14 drill none"))).toBe(true);

    // Derived groups (open or completed) and booleans (SLA) drill too.
    const open = await runReport({ ...base, groupBy: "state", drill: [{ group: "state", key: "IN_PROGRESS" }] }, ownerTech);
    expect(open.ok && open.result.kind === "tabular" && open.result.total).toBeGreaterThanOrEqual(2);
    const sla = await runReport({ ...base, groupBy: "overdue", drill: [{ group: "overdue", key: "false" }] }, ownerTech);
    expect(sla.ok).toBe(true);

    // Another technician with "own" access drills into the same row and sees none of these.
    const other = await runReport({ ...base, drill: [{ group: "priority", key: high.id }] }, otherTech);
    expect(other.ok && other.result.kind === "tabular" && other.result.rows.some((x) => x.cells.includes("P14 drill high"))).toBe(false);
    expect((await runReport({ ...base, drill: [{ group: "nope", key: "x" }] }, ownerTech)).ok).toBe(false);
  });
});
