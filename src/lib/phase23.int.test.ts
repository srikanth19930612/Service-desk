import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { MODULES } from "@/lib/permissions";
import { runReport } from "@/lib/reports/run";
import { ReportConfigSchema } from "@/lib/reports/config";
import { createRequest, updateRequest } from "@/lib/requests/service";

const MARK = "@p23.int.test";
const P = "INTP23 ";
let tech: { id: string; name: string; type: "user" };
let other: string;
let requesterId: string;
const status = async (key: string) => (await db.status.findUniqueOrThrow({ where: { systemKey: key } })).id;
const admin = { id: "p23", email: "", name: "", userType: "TECHNICIAN" as const, siteId: null, groupIds: [], siteIds: [], grants: Object.keys(MODULES).map((module) => ({ module, action: "view", scope: "ALL" as const })) };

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
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P23 Tech", userType: "TECHNICIAN" } });
  tech = { id: t.id, name: t.name, type: "user" };
  other = (await db.user.create({ data: { email: `other${MARK}`, name: "P23 Other", userType: "TECHNICIAN" } })).id;
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P23 Requester" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("request metrics", () => {
  it("count holds, reopenings and reassignments and decide first-call resolution", async () => {
    const [open, hold, resolved] = await Promise.all([status("open"), status("on_hold"), status("resolved")]);
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}metrics`, requesterId, technicianId: tech.id }, tech);
    await updateRequest(r.id, { statusId: hold }, tech);
    await db.request.update({ where: { id: r.id }, data: { statusChangedAt: new Date(Date.now() - 2 * 3_600_000) } });
    await updateRequest(r.id, { statusId: open }, tech);
    await updateRequest(r.id, { statusId: resolved, resolution: "Fixed" }, tech);
    let row = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(row).toMatchObject({ onHoldCount: 1, reopenCount: 0, technicianReassignCount: 0, firstCallResolved: true, updateCount: 3 });
    expect(row.onHoldMinutes).toBeGreaterThanOrEqual(119);

    await updateRequest(r.id, { statusId: open, technicianId: other }, tech);
    row = await db.request.findUniqueOrThrow({ where: { id: r.id } });
    expect(row).toMatchObject({ reopenCount: 1, technicianReassignCount: 1, firstCallResolved: false });

    const report = await runReport(ReportConfigSchema.parse({ dataset: "requests", type: "tabular", period: "all", filters: { reopened: ["true"] }, columns: ["ref", "subject", "reopenCount"] }), admin);
    expect(report.ok).toBe(true);
    if (report.ok && report.result.kind === "tabular") expect(report.result.rows.some((x) => x.cells.includes(`${P}metrics`))).toBe(true);
  });

  it("time spent, project and loan datasets run", async () => {
    for (const dataset of ["worklogs", "projects", "loans"]) {
      const res = await runReport(ReportConfigSchema.parse({ dataset, type: "tabular", period: "all" }), admin);
      expect(res.ok ? "ok" : res.error, dataset).toBe("ok");
    }
  });
});
