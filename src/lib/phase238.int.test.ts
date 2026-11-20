// Phase 238: the request list's Time Filter on real requests: the reference's choices narrow the
// list by last activity, each person's choice is kept on their record and applies unless the
// address names a range, never on the trash, and the export of the current view follows it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { exportHref } from "@/lib/requests/export-scope";
import { requestExportWhere } from "@/lib/requests/export-where";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { createRequest } from "@/lib/requests/service";
import { effectiveTimeFilter } from "@/lib/requests/time-filter";
import { requestTimeFilterFor, saveRequestTimeFilter } from "@/lib/requests/time-filter-store";

const MARK = "@p238.int.test";
const P = "INTP238 ";
const DAY = 86_400_000;
const ids: Record<string, string> = {};
let techId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.auditLog.deleteMany({ where: { actorId: { in: uids } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

/** This test's requests the list shows for an address, with the person's saved choice as the page applies it. */
async function listed(params: Record<string, string>) {
  const ctx = await loadUserContext(techId);
  const p = parseListParams({ view: "all", ...params });
  const time = effectiveTimeFilter(p, p.range ? "all" : await requestTimeFilterFor(techId));
  const where = buildListWhere(ctx!, { ...p, ...time }, new Date(), { firstWeekday: 1 });
  const rows = await db.request.findMany({ where: { AND: [where!, { subject: { startsWith: P } }] }, select: { subject: true }, orderBy: { subject: "asc" } });
  return rows.map((r) => r.subject.slice(P.length));
}

async function exported(href: string) {
  const ctx = await loadUserContext(techId);
  const read = await requestExportWhere(ctx!, new URL(`http://x${href}`).searchParams);
  const rows = await db.request.findMany({ where: { AND: [read!.where, { subject: { startsWith: P } }] }, select: { subject: true }, orderBy: { subject: "asc" } });
  return rows.map((r) => r.subject.slice(P.length));
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P238 Tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P238 Requester", userType: "REQUESTER" } });
  techId = t.id;
  const actor = { id: t.id, name: t.name, type: "user" as const };
  // Last activity: an hour ago, 45 days ago and 200 days ago.
  for (const [key, ago] of [
    ["a fresh", 3_600_000],
    ["b older", 45 * DAY],
    ["c old", 200 * DAY],
  ] as const) {
    ids[key] = (await createRequest({ kind: "INCIDENT", subject: `${P}${key}`, requesterId: requester.id }, actor)).id;
    await db.request.update({ where: { id: ids[key] }, data: { lastActivityAt: new Date(Date.now() - ago) } });
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request list's Time Filter", () => {
  it("narrows the list by last activity with the reference's choices", async () => {
    expect(await listed({ range: "last_24_hours" })).toEqual(["a fresh"]);
    expect(await listed({ range: "last30" })).toEqual(["a fresh"]);
    expect(await listed({ range: "last90" })).toEqual(["a fresh", "b older"]);
    expect(await listed({ range: "all" })).toEqual(["a fresh", "b older", "c old"]);
  });

  it("keeps each person's choice on their record, All until they choose", async () => {
    expect(await requestTimeFilterFor(techId)).toBe("all");
    expect(await listed({})).toEqual(["a fresh", "b older", "c old"]);
    await saveRequestTimeFilter(techId, "last90");
    expect(await requestTimeFilterFor(techId)).toBe("last90");
    expect((await db.user.findUniqueOrThrow({ where: { id: techId }, select: { listTimeFilter: true } })).listTimeFilter).toEqual({ requests: "last90" });
    await saveRequestTimeFilter(techId, "all");
    expect(await requestTimeFilterFor(techId)).toBe("all");
    expect((await db.user.findUniqueOrThrow({ where: { id: techId }, select: { listTimeFilter: true } })).listTimeFilter).toEqual({});
  });

  it("applies the choice unless the address names a range", async () => {
    await saveRequestTimeFilter(techId, "last90");
    expect(await listed({})).toEqual(["a fresh", "b older"]);
    expect(await listed({ range: "last_24_hours" })).toEqual(["a fresh"]);
    expect(await listed({ range: "all" })).toEqual(["a fresh", "b older", "c old"]);
  });

  it("exports the current view with the choice, and all data without it", async () => {
    await saveRequestTimeFilter(techId, "last90");
    expect(await exported(exportHref("view", "?view=all"))).toEqual(["a fresh", "b older"]);
    expect(await exported(exportHref("view", "?view=all&range=last_24_hours"))).toEqual(["a fresh"]);
    expect(await exported(exportHref("all", "?view=all"))).toEqual(["a fresh", "b older", "c old"]);
  });

  it("never filters the trash", async () => {
    await saveRequestTimeFilter(techId, "last_24_hours");
    await db.request.update({ where: { id: ids["c old"] }, data: { isDeleted: true } });
    expect(await listed({ view: "trash" })).toEqual(["c old"]);
  });
});
