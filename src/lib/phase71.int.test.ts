// Phase 71: one downtime for several CIs ("CIs involved").
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteDowntime, saveDowntime } from "@/lib/cmdb/downtimes";
import { saveCi } from "@/lib/cmdb/service";
import { db } from "@/lib/db";

const MARK = "@p71.int.test";
const P = "INTP71 ";
const HOUR = 3_600_000;
const EVENT = "ci.downtime.scheduled";
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let actor: { id: string; name: string; type: "user" };
const owners: Record<string, string> = {};
const cis: Record<string, string> = {};

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const found = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const downtimes = await db.ciDowntime.findMany({ where: { description: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: found.map((c) => c.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: downtimes.map((d) => d.id) } }, { subject: { startsWith: P } }] } });
  await db.ciDowntime.deleteMany({ where: { id: { in: downtimes.map((d) => d.id) } } });
  await db.ci.deleteMany({ where: { id: { in: found.map((c) => c.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

const mails = (who: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${EVENT}` } });
const history = (ci: string, action: string) => db.auditLog.count({ where: { entityType: "Ci", entityId: cis[ci], action } });
const window = (startInHours: number) => ({ scheduledStart: new Date(Date.now() + startInHours * HOUR), scheduledEnd: new Date(Date.now() + (startInHours + 2) * HOUR) });

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: EVENT } });
  await cleanup();
  const a = await db.user.create({ data: { email: `actor${MARK}`, name: "P71 actor", userType: "TECHNICIAN" } });
  actor = { id: a.id, name: a.name, type: "user" };
  const type = await db.ciType.findFirstOrThrow({ where: { isActive: true } });
  for (const key of ["mail", "web", "db"]) {
    owners[key] = (await db.user.create({ data: { email: `${key}${MARK}`, name: `P71 ${key} owner`, userType: "TECHNICIAN" } })).id;
    cis[key] = (await saveCi(null, { name: `${P}${key} server`, ciTypeId: type.id, ownerId: owners[key] }, actor)).id;
  }
  const data = { enabled: true, subject: `${P}${EVENT}`, body: "{{ci.names}}", recipients: ["ci.owner"] };
  await db.notificationTemplate.upsert({ where: { event: EVENT }, update: data, create: { event: EVENT, ...data } });
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: EVENT } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

describe("a downtime for several CIs", () => {
  it("is entered once, shows on every CI, and tells every owner", async () => {
    const d = await saveDowntime(cis.mail, null, { description: `${P}Network switch swap`, ...window(48), ciIds: [cis.mail, cis.web] }, actor);
    expect(await db.ciDowntimeCi.count({ where: { downtimeId: d.id } })).toBe(2);
    expect(await history("mail", "ci.downtime_added")).toBe(1);
    expect(await history("web", "ci.downtime_added")).toBe(1);
    expect(await mails("mail")).toBe(1);
    expect(await mails("web")).toBe(1);
    const mail = await db.emailMessage.findFirstOrThrow({ where: { toAddresses: { has: `web${MARK}` }, subject: `${P}${EVENT}` } });
    expect(mail.textBody).toContain(`${P}mail server`);
    expect(mail.textBody).toContain(`${P}web server`);
  });

  it("adds and removes CIs on edit, with history on each, and tells the CIs added", async () => {
    const d = await saveDowntime(cis.mail, null, { description: `${P}Storage upgrade`, ...window(72), ciIds: [cis.mail, cis.web] }, actor);
    const before = await mails("db");
    const at = { scheduledStart: d.scheduledStart, scheduledEnd: d.scheduledEnd };
    await saveDowntime(cis.mail, d.id, { description: `${P}Storage upgrade`, ...at, ciIds: [cis.mail, cis.db] }, actor);
    expect((await db.ciDowntimeCi.findMany({ where: { downtimeId: d.id } })).map((l) => l.ciId).sort()).toEqual([cis.db, cis.mail].sort());
    expect(await history("web", "ci.downtime_removed")).toBe(1);
    expect(await history("db", "ci.downtime_added")).toBeGreaterThanOrEqual(1);
    expect(await mails("db")).toBe(before + 1);
    // Without a list, an edit keeps the CIs it covers.
    await saveDowntime(cis.mail, d.id, { description: `${P}Storage upgrade, notes`, ...at }, actor);
    expect(await db.ciDowntimeCi.count({ where: { downtimeId: d.id } })).toBe(2);
    // Deleting it from one CI takes it off all, with history on each.
    await deleteDowntime(cis.db, d.id, actor);
    expect(await db.ciDowntime.count({ where: { id: d.id } })).toBe(0);
    expect(await history("mail", "ci.downtime_deleted")).toBeGreaterThanOrEqual(1);
    expect(await history("db", "ci.downtime_deleted")).toBeGreaterThanOrEqual(1);
  });

  it("needs at least one live CI", async () => {
    await expect(saveDowntime(cis.mail, null, { description: `${P}Nothing`, ...window(10), ciIds: [] }, actor)).rejects.toThrow();
    const gone = await saveCi(null, { name: `${P}gone server`, ciTypeId: (await db.ciType.findFirstOrThrow({ where: { isActive: true } })).id }, actor);
    await db.ci.update({ where: { id: gone.id }, data: { isDeleted: true } });
    await expect(saveDowntime(cis.mail, null, { description: `${P}Gone`, ...window(10), ciIds: [cis.mail, gone.id] }, actor)).rejects.toThrow(/Check the highlighted/);
  });
});
