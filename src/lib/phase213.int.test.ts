// Phase 213: the request list's sorts on real requests: technicians by name with none last both
// ways, urgency in its Setup order, the template's service category, the list's own filter kept,
// and a date column by the database with empty dates last.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requestOrderBy } from "@/lib/requests/queries";
import { requestSortIds } from "@/lib/requests/sort-ids";

const MARK = "@p213.int.test";
const P = "INTP213 ";
const ids: Record<string, string> = {};
const mine: Prisma.RequestWhereInput = { subject: { startsWith: P } };
const named = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id));

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: mine, select: { id: true } });
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: reqs.map((r) => r.id) } }, { actorId: { in: uids } }] } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.requestTemplate.deleteMany({ where: { name: { startsWith: P } } });
  await db.serviceCategory.deleteMany({ where: { name: { startsWith: P } } });
  await db.urgency.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const u = (key: string, name: string, userType: "TECHNICIAN" | "REQUESTER" = "TECHNICIAN") => db.user.create({ data: { email: `${key}${MARK}`, name, userType } });
  const [bob, ann, requester] = await Promise.all([u("bob", "bob P213"), u("ann", "Ann P213"), u("req", "P213 Requester", "REQUESTER")]);
  const open = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
  // Ranked by Setup order, against their names: "Z first" comes first.
  const zFirst = await db.urgency.create({ data: { name: `${P}Z first`, sortOrder: -900 } });
  const aLast = await db.urgency.create({ data: { name: `${P}A last`, sortOrder: 900 } });
  const [hardware, access] = await Promise.all([db.serviceCategory.create({ data: { name: `${P}Hardware` } }), db.serviceCategory.create({ data: { name: `${P}access` } })]);
  const [laptop, vpn] = await Promise.all([
    db.requestTemplate.create({ data: { name: `${P}Laptop`, serviceCategoryId: hardware.id } }),
    db.requestTemplate.create({ data: { name: `${P}VPN`, serviceCategoryId: access.id } }),
  ]);
  let last = (await db.request.aggregate({ _max: { number: true } }))._max.number ?? 0;
  for (const [key, data] of [
    ["one", { technicianId: bob.id, urgencyId: aLast.id, templateId: laptop.id, resolutionDueAt: new Date("2031-05-02T00:00:00Z") }],
    ["two", { technicianId: null, urgencyId: zFirst.id, templateId: vpn.id, resolutionDueAt: null }],
    ["three", { technicianId: ann.id, urgencyId: null, templateId: null, resolutionDueAt: new Date("2031-05-01T00:00:00Z") }],
  ] as const) {
    last += 1;
    ids[key] = (await db.request.create({ data: { number: last, kind: "INCIDENT", subject: `${P}${key}`, requesterId: requester.id, statusId: open.id, ...data } })).id;
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request list's sorts worked out per request", () => {
  it("put technicians by name, case aside, with none last whichever way", async () => {
    expect(named(await requestSortIds(mine, "technician", "asc"))).toEqual(["three", "one", "two"]);
    expect(named(await requestSortIds(mine, "technician", "desc"))).toEqual(["one", "three", "two"]);
  });

  it("put urgency in its Setup order and the template's service category by name", async () => {
    expect(named(await requestSortIds(mine, "urgency", "asc"))).toEqual(["two", "one", "three"]);
    expect(named(await requestSortIds(mine, "serviceCategory", "asc"))).toEqual(["two", "one", "three"]);
    expect(named(await requestSortIds(mine, "template", "desc"))).toEqual(["two", "one", "three"]);
    // The list's own filter is kept.
    expect(named(await requestSortIds({ AND: [mine, { technicianId: { not: null } }] }, "technician", "desc"))).toEqual(["one", "three"]);
  });
});

describe("the request list's sorts by the database", () => {
  it("put Due by date with no date last both ways", async () => {
    const order = async (dir: "asc" | "desc") => named((await db.request.findMany({ where: mine, orderBy: requestOrderBy({ sort: "dueBy", dir }), select: { id: true } })).map((r) => r.id));
    expect(await order("asc")).toEqual(["three", "one", "two"]);
    expect(await order("desc")).toEqual(["one", "three", "two"]);
  });
});
