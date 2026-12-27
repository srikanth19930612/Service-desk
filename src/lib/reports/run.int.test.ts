import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { ReportConfigSchema } from "./config";
import { runReport } from "./run";

const MARK = "@rp.int.test";
let groupA: string;
let groupB: string;
let tech: CurrentUser;
let admin: CurrentUser;
const created: string[] = [];

async function cleanup() {
  const reqs = await db.request.findMany({ where: { subject: { startsWith: "INTRP " } }, select: { id: true } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: "INTRP " } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const cfg = (c: object) => ReportConfigSchema.parse({ period: "all", ...c });

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "RP Tech", userType: "TECHNICIAN" } });
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "RP Requester" } });
  groupA = (await db.technicianGroup.create({ data: { name: "INTRP Group A", members: { create: { userId: u.id } } } })).id;
  groupB = (await db.technicianGroup.create({ data: { name: "INTRP Group B" } })).id;
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  for (const [subject, groupId, resolvedHours] of [
    ["INTRP a1", groupA, 2],
    ["INTRP a2", groupA, 4],
    ["INTRP b1", groupB, 10],
  ] as const) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    const createdAt = new Date(Date.now() - 24 * 3_600_000);
    const r = await db.request.create({
      data: { number: Number(nextval), subject, requesterId: requester.id, groupId, statusId: open.id, createdAt, resolvedAt: new Date(createdAt.getTime() + resolvedHours * 3_600_000) },
    });
    created.push(r.id);
  }
  const base = { email: "", name: "", userType: "TECHNICIAN" as const, siteIds: [], isActive: true };
  tech = { ...base, id: u.id, groupIds: [groupA], grants: [{ module: "requests", action: "view", scope: "GROUP" }, { module: "reports", action: "view", scope: "ALL" }] } as unknown as CurrentUser;
  admin = { ...base, id: "admin", groupIds: [], grants: [{ module: "requests", action: "view", scope: "ALL" }] } as unknown as CurrentUser;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("reports", () => {
  it("counts only what the viewer may see", async () => {
    const config = cfg({ dataset: "requests", type: "summary", groupBy: "group", filters: { group: [groupA, groupB] } });
    const asTech = await runReport(config, tech);
    const asAdmin = await runReport(config, admin);
    if (!asTech.ok || asTech.result.kind !== "summary" || !asAdmin.ok || asAdmin.result.kind !== "summary") throw new Error("expected summaries");
    expect(asTech.result.rows.map((r) => [r.label, r.value])).toEqual([["INTRP Group A", 2]]);
    expect(asAdmin.result.rows.map((r) => [r.label, r.value])).toEqual([
      ["INTRP Group A", 2],
      ["INTRP Group B", 1],
    ]);
  });

  it("averages clock hours per group and lists records with links", async () => {
    const avg = await runReport(cfg({ dataset: "requests", type: "summary", groupBy: "group", measure: "resolutionHours", filters: { group: [groupA, groupB] } }), admin);
    if (!avg.ok || avg.result.kind !== "summary") throw new Error("expected summary");
    expect(avg.result.rows.map((r) => [r.label, r.display])).toEqual([
      ["INTRP Group B", "10.0 h"],
      ["INTRP Group A", "3.0 h"],
    ]);
    const table = await runReport(cfg({ dataset: "requests", type: "tabular", columns: ["subject", "group"], filters: { group: [groupA] } }), tech);
    if (!table.ok || table.result.kind !== "tabular") throw new Error("expected table");
    expect(table.result.rows.map((r) => r.cells[0]).sort()).toEqual(["INTRP a1", "INTRP a2"]);
    expect(table.result.rows[0].href).toMatch(/^\/requests\/\d+$/);
  });

  it("builds a matrix and a time series, and refuses unknown fields or data the user cannot see", async () => {
    const m = await runReport(cfg({ dataset: "requests", type: "matrix", groupBy: "group", groupBy2: "kind", filters: { group: [groupA, groupB] } }), admin);
    if (!m.ok || m.result.kind !== "matrix") throw new Error("expected matrix");
    expect(m.result.cells[`${groupA}|INCIDENT`]).toBe(2);
    const ts = await runReport(cfg({ dataset: "requests", type: "timeseries", interval: "day", period: "7d", filters: { group: [groupA] } }), tech);
    if (!ts.ok || ts.result.kind !== "timeseries") throw new Error("expected series");
    expect(ts.result.buckets.reduce((s, b) => s + b.value, 0)).toBe(2);
    expect(ts.result.buckets.length).toBeGreaterThanOrEqual(7);

    const bad = await runReport(cfg({ dataset: "requests", type: "summary", groupBy: "passwordHash" }), admin);
    expect(bad).toMatchObject({ ok: false, error: expect.stringMatching(/no longer available/) });
    // Phase 507: a matrix without its columns says what to choose, not that "undefined" is gone.
    const half = await runReport(cfg({ dataset: "requests", type: "matrix", groupBy: "status" }), admin);
    expect(half).toMatchObject({ ok: false, error: expect.stringMatching(/^A matrix report needs a second grouping/) });
    const noAccess = await runReport(cfg({ dataset: "assets", type: "summary", groupBy: "state" }), tech);
    expect(noAccess).toMatchObject({ ok: false, error: expect.stringMatching(/do not have access/) });
  });
});
