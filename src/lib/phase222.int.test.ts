// Phase 222: the request list's column search row on additional field columns, on real requests:
// each kind of field matched as its column shows it.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadUserContext } from "@/lib/auth/user-context";
import { db } from "@/lib/db";
import { buildListWhere, parseListParams } from "@/lib/requests/queries";
import { createRequest } from "@/lib/requests/service";
import { requestFieldDefs } from "@/lib/requests/sort-ids";

const MARK = "@p222.int.test";
const P = "INTP222 ";

let tech = { id: "", name: "", type: "user" as const };

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const uids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { subject: { startsWith: P } }, select: { id: true } });
  const rids = reqs.map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: rids } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: rids } } });
  await db.request.deleteMany({ where: { id: { in: rids } } });
  await db.customField.deleteMany({ where: { key: { startsWith: "p222_" } } });
  await db.userRole.deleteMany({ where: { userId: { in: uids } } });
  await db.user.deleteMany({ where: { id: { in: uids } } });
}

beforeAll(async () => {
  await cleanup();
  const admin = await db.role.findUniqueOrThrow({ where: { name: "Administrator" } });
  const t = await db.user.create({ data: { email: `tech${MARK}`, name: "P222 tech", userType: "TECHNICIAN", roles: { create: { roleId: admin.id } } } });
  tech = { id: t.id, name: t.name, type: "user" };
  const requester = (await db.user.create({ data: { email: `requester${MARK}`, name: "P222 requester", userType: "REQUESTER" } })).id;
  await db.customField.createMany({
    data: [
      { key: "p222_region", label: "P222 Region", type: "TEXT" },
      { key: "p222_tier", label: "P222 Tier", type: "SELECT", options: [{ key: "gold", label: "Gold plan" }, { key: "bronze", label: "Bronze plan" }] },
      { key: "p222_areas", label: "P222 Areas", type: "MULTI_SELECT", options: [{ key: "lab", label: "Lab" }, { key: "hq", label: "Head office" }] },
      { key: "p222_seats", label: "P222 Seats", type: "NUMBER" },
      { key: "p222_urgent", label: "P222 Urgent", type: "CHECKBOX" },
      { key: "p222_since", label: "P222 Since", type: "DATE" },
      { key: "p222_off", label: "P222 Switched off", type: "TEXT", isActive: false },
    ],
  });
  const make = async (name: string, customFields: Record<string, unknown>) => {
    const r = await createRequest({ kind: "INCIDENT", subject: `${P}${name}`, requesterId: requester }, tech);
    await db.request.update({ where: { id: r.id }, data: { customFields: customFields as object } });
  };
  await make("north", { p222_region: "North wing", p222_tier: "gold", p222_areas: ["lab", "hq"], p222_seats: 12, p222_urgent: true, p222_since: "2026-03-01", p222_off: "hidden" });
  await make("south", { p222_region: "South annex", p222_tier: "bronze", p222_areas: ["lab"], p222_seats: 120, p222_since: "2025-11-20" });
  await make("blank", {});
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

async function found(sp: Record<string, string>) {
  const ctx = await loadUserContext(tech.id);
  const fieldDefs = await requestFieldDefs();
  const rows = await db.request.findMany({ where: { AND: [buildListWhere(ctx!, parseListParams({ view: "all", ...sp }), new Date(), { fieldDefs })!, { subject: { startsWith: P } }] }, select: { subject: true } });
  return rows.map((r) => r.subject.slice(P.length)).sort();
}

describe("searching additional field columns", () => {
  it("finds text in any case, and a date by its digits", async () => {
    expect(await found({ "cs_cf.p222_region": "WING" })).toEqual(["north"]);
    expect(await found({ "cs_cf.p222_region": "n" })).toEqual(["north", "south"]);
    expect(await found({ "cs_cf.p222_since": "2025-11" })).toEqual(["south"]);
  });

  it("finds a pick list by the label shown, not its key", async () => {
    expect(await found({ "cs_cf.p222_tier": "gold PLAN" })).toEqual(["north"]);
    expect(await found({ "cs_cf.p222_tier": "plan" })).toEqual(["north", "south"]);
    expect(await found({ "cs_cf.p222_tier": "bronze" })).toEqual(["south"]);
    // The key alone is not what the column shows.
    expect(await found({ "cs_cf.p222_areas": "hq" })).toEqual([]);
    expect(await found({ "cs_cf.p222_areas": "head" })).toEqual(["north"]);
    expect(await found({ "cs_cf.p222_areas": "lab" })).toEqual(["north", "south"]);
  });

  it("finds a number by its value, and a ticked box by Yes", async () => {
    expect(await found({ "cs_cf.p222_seats": "12" })).toEqual(["north"]);
    expect(await found({ "cs_cf.p222_seats": "120" })).toEqual(["south"]);
    expect(await found({ "cs_cf.p222_urgent": "yes" })).toEqual(["north"]);
    expect(await found({ "cs_cf.p222_urgent": "no" })).toEqual([]);
  });

  it("takes every box together with the list's own column search", async () => {
    expect(await found({ "cs_cf.p222_tier": "plan", "cs_cf.p222_areas": "head" })).toEqual(["north"]);
    expect(await found({ "cs_cf.p222_tier": "plan", cs_subject: "south" })).toEqual(["south"]);
  });

  it("leaves out a field that is switched off or gone", async () => {
    expect(await found({ "cs_cf.p222_off": "hidden" })).toEqual(["blank", "north", "south"]);
    expect(await found({ "cs_cf.p222_nothing": "x" })).toEqual(["blank", "north", "south"]);
  });
});
