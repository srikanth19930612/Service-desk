// Phase 86: the audit log's filters — free text over operations, record types, record ids and
// people; the record type; time ranges in the app's time zone; newest or oldest first.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { auditOrder, auditQuery, auditWhere, parseAuditParams } from "@/lib/audit-log";
import { db } from "@/lib/db";

const MARK = "@p86.int.test";
const TYPE = "INTP86Thing";
let actorId = "";
const DAY = 86_400_000;

async function cleanup() {
  await db.auditLog.deleteMany({ where: { entityType: { startsWith: TYPE } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

/** The P86 actions matching these query parameters, in the order asked. */
async function found(sp: Record<string, string>) {
  const p = parseAuditParams(sp);
  const rows = await db.auditLog.findMany({ where: { AND: [auditWhere(p), { entityType: { startsWith: TYPE } }] }, orderBy: auditOrder(p), select: { action: true } });
  return rows.map((r) => r.action);
}

beforeAll(async () => {
  await cleanup();
  actorId = (await db.user.create({ data: { email: `zelda${MARK}`, name: "P86 Zelda Auditor", userType: "TECHNICIAN" } })).id;
  const now = Date.now();
  await db.auditLog.createMany({
    data: [
      { actorId, action: "p86.created", entityType: TYPE, entityId: "rec-alpha", createdAt: new Date(now - 60_000) },
      { actorId, action: "p86.updated", entityType: `${TYPE}Other`, entityId: "rec-beta", createdAt: new Date(now - 10 * DAY) },
      { actorType: "system", action: "p86.expired", entityType: TYPE, entityId: "rec-gamma", createdAt: new Date(now - 45 * DAY) },
    ],
  });
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("audit log filters", () => {
  it("match text over operations, record types, record ids and people", async () => {
    expect(await found({ q: "UPDATED" })).toEqual(["p86.updated"]);
    expect(await found({ q: "zelda" })).toEqual(["p86.updated", "p86.created"].reverse());
    expect(await found({ q: `zelda${MARK}` })).toHaveLength(2);
    expect(await found({ q: "rec-gamma" })).toEqual(["p86.expired"]);
    // A record id matches whole, not in part.
    expect(await found({ q: "rec-" })).toEqual([]);
    expect(await found({ q: "system" })).toEqual(["p86.expired"]);
    expect(await found({ q: `${TYPE}Other` })).toEqual(["p86.updated"]);
  });

  it("narrow by record type and time range, newest or oldest first", async () => {
    expect(await found({ entity: TYPE })).toEqual(["p86.created", "p86.expired"]);
    expect(await found({ range: "today" })).toEqual(["p86.created"]);
    expect(await found({ range: "last30" })).toEqual(["p86.created", "p86.updated"]);
    expect(await found({})).toEqual(["p86.created", "p86.updated", "p86.expired"]);
    expect(await found({ order: "oldest" })).toEqual(["p86.expired", "p86.updated", "p86.created"]);
    const day = (ms: number) => new Date(Date.now() - ms).toISOString().slice(0, 10);
    expect(await found({ range: "custom", from: day(50 * DAY), to: day(40 * DAY) })).toEqual(["p86.expired"]);
  });

  it("read only known values from the address and write them back", () => {
    const p = parseAuditParams({ q: "  x ", range: "bogus", from: "2026-13-99", order: "sideways", entity: ["a", "b"] });
    expect(p).toEqual({ q: "x", entity: "", range: "", from: "", to: "", order: "newest" });
    expect(auditQuery(parseAuditParams({ q: "sign in", range: "custom", from: "2026-01-01", order: "oldest" }), { page: 3 })).toBe("?q=sign+in&range=custom&from=2026-01-01&order=oldest&page=3");
    expect(auditQuery(parseAuditParams({}))).toBe("");
  });
});
