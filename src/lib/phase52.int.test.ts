// Phase 52: CI downtimes and the reference's CMDB notification rules.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deleteDowntime, saveDowntime, sendDowntimeNotices } from "@/lib/cmdb/downtimes";
import { saveCi } from "@/lib/cmdb/service";
import { db } from "@/lib/db";

const MARK = "@p52.int.test";
const P = "INTP52 ";
const EVENTS = ["ci.downtime.scheduled", "ci.downtime.start.soon", "ci.downtime.end.soon"];
type Person = { id: string; name: string; email: string };
const people: Record<string, Person> = {};
let saved: Awaited<ReturnType<typeof db.notificationTemplate.findMany>> = [];
let ciId = "";
const HOUR = 3_600_000;

const actorOf = (p: Person) => ({ id: p.id, name: p.name, type: "user" as const });
const setRule = (event: string, recipients: string[], extra: { enabled?: boolean; leadDays?: number | null } = {}) => {
  const data = { enabled: true, subject: `${P}${event}`, body: "{{ci.names}} {{downtime.description}} {{downtime.start}}", recipients, ...extra };
  return db.notificationTemplate.upsert({ where: { event }, update: data, create: { event, ...data } });
};
const count = (who: string, event: string) => db.emailMessage.count({ where: { toAddresses: { has: `${who}${MARK}` }, subject: `${P}${event}` } });

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const cis = await db.ci.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const downtimes = await db.ciDowntime.findMany({ where: { description: { startsWith: P } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { entityId: { in: cis.map((c) => c.id) } } });
  await db.emailMessage.deleteMany({ where: { OR: [{ entityId: { in: downtimes.map((d) => d.id) } }, { subject: { startsWith: P } }] } });
  await db.ciDowntime.deleteMany({ where: { id: { in: downtimes.map((d) => d.id) } } });
  await db.ci.deleteMany({ where: { id: { in: cis.map((c) => c.id) } } });
  await db.user.deleteMany({ where: { id: { in: users.map((u) => u.id) } } });
}

beforeAll(async () => {
  saved = await db.notificationTemplate.findMany({ where: { event: { in: EVENTS } } });
  for (const name of ["actor", "tech", "owner", "manager"]) people[name] = { id: "", name: `P52 ${name}`, email: `${name}${MARK}` };
  await cleanup();
  for (const [key, p] of Object.entries(people)) p.id = (await db.user.create({ data: { email: p.email, name: p.name, userType: key === "manager" ? "REQUESTER" : "TECHNICIAN" } })).id;
  const type = await db.ciType.findFirstOrThrow({ where: { isActive: true } });
  ciId = (await saveCi(null, { name: `${P}Mail server`, ciTypeId: type.id, ownerId: people.owner.id, managedById: people.manager.id }, actorOf(people.actor))).id;
});

afterAll(async () => {
  await db.notificationTemplate.deleteMany({ where: { event: { in: EVENTS } } });
  for (const r of saved) await db.notificationTemplate.create({ data: { ...r, recipients: r.recipients ?? undefined } });
  await cleanup();
  await db.$disconnect();
});

describe("CI downtimes", () => {
  it("keep Managed by on the CI", async () => {
    expect((await db.ci.findUniqueOrThrow({ where: { id: ciId } })).managedById).toBe(people.manager.id);
  });

  it("tell the picked people and the CI's owner and manager when picked, never the actor", async () => {
    await setRule("ci.downtime.scheduled", ["ci.owner", "ci.manager", people.tech.id, people.actor.id]);
    const start = new Date(Date.now() + 2 * 24 * HOUR);
    const d = await saveDowntime(ciId, null, { description: `${P}Patch window`, scheduledStart: start, scheduledEnd: new Date(start.getTime() + 2 * HOUR) }, actorOf(people.actor));
    for (const who of ["tech", "owner", "manager"]) expect(await count(who, "ci.downtime.scheduled"), who).toBe(1);
    expect(await count("actor", "ci.downtime.scheduled")).toBe(0);
    // The manager is a requester: no console link for them.
    const mail = await db.emailMessage.findFirstOrThrow({ where: { toAddresses: { has: `manager${MARK}` }, subject: `${P}ci.downtime.scheduled` } });
    expect(mail.textBody).not.toContain("/cmdb/");
    // Only the owner picked: the manager is left out. Saving without moving the window is quiet.
    await setRule("ci.downtime.scheduled", ["ci.owner"]);
    await saveDowntime(ciId, d.id, { description: `${P}Patch window, notes`, scheduledStart: start, scheduledEnd: new Date(start.getTime() + 2 * HOUR) }, actorOf(people.actor));
    expect(await count("owner", "ci.downtime.scheduled")).toBe(1);
    await saveDowntime(ciId, d.id, { description: `${P}Patch window`, scheduledStart: new Date(start.getTime() + HOUR), scheduledEnd: new Date(start.getTime() + 3 * HOUR) }, actorOf(people.actor));
    expect(await count("owner", "ci.downtime.scheduled")).toBe(2);
    expect(await count("manager", "ci.downtime.scheduled")).toBe(1);
  });

  it("send start and end notices once per time, within the rule's hours (one hour when empty)", async () => {
    await setRule("ci.downtime.start.soon", ["ci.owner"], { leadDays: 3 });
    await setRule("ci.downtime.end.soon", ["ci.owner"], { leadDays: null });
    const now = new Date("2031-05-01T08:00:00Z");
    const d = await saveDowntime(ciId, null, { description: `${P}Disk swap`, scheduledStart: new Date(now.getTime() + 4 * HOUR), scheduledEnd: new Date(now.getTime() + 6 * HOUR) }, actorOf(people.actor));
    const mails = (event: string) => db.emailMessage.count({ where: { entityId: d.id, subject: `${P}${event}` } });
    await sendDowntimeNotices(now);
    expect(await mails("ci.downtime.start.soon")).toBe(0);
    await sendDowntimeNotices(new Date(now.getTime() + 1 * HOUR + 1));
    expect(await mails("ci.downtime.start.soon")).toBe(1);
    await sendDowntimeNotices(new Date(now.getTime() + 2 * HOUR));
    expect(await mails("ci.downtime.start.soon")).toBe(1);
    // End: one hour before by default.
    await sendDowntimeNotices(new Date(now.getTime() + 4.5 * HOUR));
    expect(await mails("ci.downtime.end.soon")).toBe(0);
    await sendDowntimeNotices(new Date(now.getTime() + 5.5 * HOUR));
    expect(await mails("ci.downtime.end.soon")).toBe(1);
    // A downtime already over gets nothing; deleting removes it.
    await deleteDowntime(ciId, d.id, actorOf(people.actor));
    expect(await db.ciDowntime.count({ where: { id: d.id } })).toBe(0);
  });

  it("stamp notices while the rule is off, so switching it on sends no old news", async () => {
    await setRule("ci.downtime.start.soon", ["ci.owner"], { enabled: false, leadDays: 2 });
    const now = new Date("2031-06-01T08:00:00Z");
    const d = await saveDowntime(ciId, null, { description: `${P}Firmware`, scheduledStart: new Date(now.getTime() + HOUR), scheduledEnd: new Date(now.getTime() + 3 * HOUR) }, actorOf(people.actor));
    await sendDowntimeNotices(now);
    await setRule("ci.downtime.start.soon", ["ci.owner"], { enabled: true, leadDays: 2 });
    await sendDowntimeNotices(new Date(now.getTime() + HOUR / 2));
    expect(await db.emailMessage.count({ where: { entityId: d.id, subject: `${P}ci.downtime.start.soon` } })).toBe(0);
    // Rejects a window that ends before it starts.
    await expect(saveDowntime(ciId, null, { description: `${P}Bad`, scheduledStart: now, scheduledEnd: new Date(now.getTime() - HOUR) }, actorOf(people.actor))).rejects.toThrow("Check the highlighted fields");
  });
});
