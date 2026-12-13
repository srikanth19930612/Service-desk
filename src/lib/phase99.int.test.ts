// Phase 99: a list of records grouped by a field (the reference's grouped list): rows come by
// group, groups by name with the empty one last, each with its count.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { ReportConfigSchema } from "@/lib/reports/config";
import { configFromParams, paramsFromConfig } from "@/lib/reports/params";
import { EMPTY, runReport } from "@/lib/reports/run";

const MARK = "@p99.int.test";
const P = "INTP99 ";
let viewer: CurrentUser;
let asha = "";
let bala = "";
let groupId = "";

async function cleanup() {
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.technicianGroup.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  asha = (await db.user.create({ data: { email: `asha${MARK}`, name: "P99 Asha", userType: "TECHNICIAN" } })).id;
  bala = (await db.user.create({ data: { email: `bala${MARK}`, name: "P99 Bala", userType: "TECHNICIAN" } })).id;
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P99 Requester" } });
  groupId = (await db.technicianGroup.create({ data: { name: `${P}Desk` } })).id;
  const open = await db.status.findUniqueOrThrow({ where: { systemKey: "open" } });
  for (const [subject, technicianId, hoursAgo] of [
    [`${P}b old`, bala, 5],
    [`${P}none`, null, 1],
    [`${P}a`, asha, 3],
    [`${P}b new`, bala, 2],
  ] as const) {
    const [{ nextval }] = await db.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('request_number_seq')`;
    await db.request.create({ data: { number: Number(nextval), subject, requesterId: requester.id, groupId, technicianId, statusId: open.id, createdAt: new Date(Date.now() - hoursAgo * 3_600_000) } });
  }
  viewer = {
    id: asha,
    email: "",
    name: "P99 Asha",
    userType: "TECHNICIAN",
    siteIds: [],
    isActive: true,
    groupIds: [groupId],
    grants: [
      { module: "requests", action: "view", scope: "GROUP" },
      { module: "reports", action: "view", scope: "ALL" },
    ],
  } as unknown as CurrentUser;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("grouped lists", () => {
  it("list records by group, groups by name with the empty one last", async () => {
    // Its own group only: a group technician also sees requests no one has routed yet (Phase 372).
    const config = ReportConfigSchema.parse({ dataset: "requests", type: "tabular", period: "all", columns: ["subject"], filters: { group: [groupId] }, listGroupBy: "technician" });
    const outcome = await runReport(config, viewer);
    if (!outcome.ok || outcome.result.kind !== "tabular") throw new Error("expected a list");
    const r = outcome.result;
    expect(r.groupLabel).toBe("Technician");
    expect(r.groups).toEqual([
      { key: asha, label: "P99 Asha", count: 1 },
      { key: bala, label: "P99 Bala", count: 2 },
      { key: EMPTY, label: "Unassigned", count: 1 },
    ]);
    // Within a group, newest first.
    expect(r.rows.map((x) => x.cells[0])).toEqual([`${P}a`, `${P}b new`, `${P}b old`, `${P}none`]);
  });

  it("stay plain without a grouping, and refuse one that no longer exists", async () => {
    const plain = await runReport(ReportConfigSchema.parse({ dataset: "requests", type: "tabular", period: "all", columns: ["subject"] }), viewer);
    expect(plain.ok && plain.result.kind === "tabular" && plain.result.groups).toBeUndefined();
    const gone = await runReport(ReportConfigSchema.parse({ dataset: "requests", type: "tabular", period: "all", listGroupBy: "nope" }), viewer);
    expect(gone.ok).toBe(false);
  });

  it("keep the grouping in the builder's URL", () => {
    const config = ReportConfigSchema.parse({ dataset: "requests", type: "tabular", listGroupBy: "priority" });
    expect(configFromParams(Object.fromEntries(new URLSearchParams(paramsFromConfig(config))))?.listGroupBy).toBe("priority");
  });
});
