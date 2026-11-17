// Phase 216: the request list's additional fields on real requests: the active fields in Setup's
// order, and requests sorted by a field with empty last, keeping the list's own filter.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { requestFieldDefs, requestFieldSortIds } from "@/lib/requests/sort-ids";

const MARK = "@p216.int.test";
const P = "INTP216 ";
const KEYS = { seats: "intp216_seats", tier: "intp216_tier", gone: "intp216_gone" };
const ids: Record<string, string> = {};
const mine: Prisma.RequestWhereInput = { subject: { startsWith: P } };
const named = (list: string[]) => list.map((id) => Object.keys(ids).find((k) => ids[k] === id));

async function cleanup() {
  const reqs = await db.request.findMany({ where: mine, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: reqs.map((r) => r.id) } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.customField.deleteMany({ where: { key: { in: Object.values(KEYS) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

beforeAll(async () => {
  await cleanup();
  const requester = await db.user.create({ data: { email: `req${MARK}`, name: "P216 Requester", userType: "REQUESTER" } });
  const open = await db.status.findFirstOrThrow({ where: { systemKey: "open" } });
  await db.customField.createMany({
    data: [
      { key: KEYS.tier, label: "INTP216 Tier", type: "SELECT", options: [{ key: "gold", label: "Gold" }, { key: "bronze", label: "Bronze" }], sortOrder: 9001 },
      { key: KEYS.seats, label: "INTP216 Seats", type: "NUMBER", sortOrder: 9000 },
      { key: KEYS.gone, label: "INTP216 Gone", type: "TEXT", isActive: false },
    ],
  });
  let last = (await db.request.aggregate({ _max: { number: true } }))._max.number ?? 0;
  for (const [key, cf] of [
    ["ten", { [KEYS.seats]: 10, [KEYS.tier]: "gold" }],
    ["nine", { [KEYS.seats]: 9, [KEYS.tier]: "bronze" }],
    ["none", {}],
  ] as const) {
    last += 1;
    ids[key] = (await db.request.create({ data: { number: last, kind: "INCIDENT", subject: `${P}${key}`, requesterId: requester.id, statusId: open.id, customFields: cf } })).id;
  }
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("the request list's additional fields", () => {
  it("are the active ones, in Setup's order", async () => {
    const keys = (await requestFieldDefs()).map((d) => d.key).filter((k) => k.startsWith("intp216_"));
    expect(keys).toEqual([KEYS.seats, KEYS.tier]);
  });

  it("sort requests, empty last whichever way, keeping the list's filter", async () => {
    const defs = await requestFieldDefs();
    const seats = defs.find((d) => d.key === KEYS.seats)!;
    const tier = defs.find((d) => d.key === KEYS.tier)!;
    expect(named(await requestFieldSortIds(mine, seats, "asc"))).toEqual(["nine", "ten", "none"]);
    expect(named(await requestFieldSortIds(mine, seats, "desc"))).toEqual(["ten", "nine", "none"]);
    expect(named(await requestFieldSortIds(mine, tier, "asc"))).toEqual(["nine", "ten", "none"]);
    expect(named(await requestFieldSortIds({ AND: [mine, { id: { not: ids.ten } }] }, seats, "desc"))).toEqual(["nine", "none"]);
  });
});
