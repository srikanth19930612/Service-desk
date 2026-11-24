// Phase 295: forms now send back a stored choice their list no longer offers (it used to be cleared on
// save). A downtime's type switched off since must then still save, while a new pick of it is refused.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { saveDowntime } from "@/lib/cmdb/downtimes";
import type { ChangeActor } from "@/lib/changes/service";
import { db } from "@/lib/db";

const MARK = "@p295.int.test";
const P = "INTP295 ";
let actor: ChangeActor;

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const ids = cis.map((c) => c.id);
  await db.auditLog.deleteMany({ where: { OR: [{ entityId: { in: ids } }, { actorId: { in: users.map((u) => u.id) } }] } });
  await db.ciDowntime.deleteMany({ where: { description: { startsWith: P } } });
  await db.ci.deleteMany({ where: { id: { in: ids } } });
  await db.downtimeType.deleteMany({ where: { name: { startsWith: P } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  await cleanup();
  const u = await db.user.create({ data: { email: `tech${MARK}`, name: "P295 Tech", userType: "TECHNICIAN" } });
  actor = { id: u.id, name: u.name, type: "user" };
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

const window = { scheduledStart: new Date("2031-08-01T22:00:00Z"), scheduledEnd: new Date("2031-08-02T01:00:00Z") };

describe("a downtime's type switched off since", () => {
  it("stays when the downtime is saved again, and cannot be picked anew", async () => {
    const ciType = await db.ciType.findFirstOrThrow();
    const ci = await db.ci.create({ data: { name: `${P}Core switch`, ciTypeId: ciType.id } });
    const type = await db.downtimeType.create({ data: { name: `${P}Planned`, isActive: true } });
    const d = await saveDowntime(ci.id, null, { description: `${P}Firmware`, ...window, typeId: type.id }, actor);
    await db.downtimeType.update({ where: { id: type.id }, data: { isActive: false } });

    // The downtime saved again with the type it has: kept.
    await saveDowntime(ci.id, d.id, { description: `${P}Firmware, longer`, ...window, typeId: type.id }, actor);
    expect((await db.ciDowntime.findUniqueOrThrow({ where: { id: d.id } })).typeId).toBe(type.id);

    // A new downtime with it: refused.
    await expect(saveDowntime(ci.id, null, { description: `${P}Another`, ...window, typeId: type.id }, actor)).rejects.toMatchObject({ fieldErrors: { typeId: ["Choose an active downtime type."] } });
  });
});
