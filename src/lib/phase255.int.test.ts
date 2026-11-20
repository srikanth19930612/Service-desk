// Phase 255: the reference's Maintenance ID Settings on the real sequences: a kind's next number
// moves forward and the next schedule of that kind takes it (or a later one, should another test
// raise one meanwhile); numbers behind the sequence or already used are refused; other kinds stay.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { maintenanceRef, prefixesOf } from "@/lib/maintenance/list";
import { maintenanceNumbering, setNextMaintenanceNumber } from "@/lib/maintenance/numbering";
import { deleteSchedule, saveSchedule, type MaintenanceInput } from "@/lib/maintenance/service";
import { SETTINGS } from "@/lib/settings";

const MARK = "@p255.int.test";
const P = "INTP255 ";
let techId = "";

async function cleanup() {
  for (const s of await db.maintenanceSchedule.findMany({ where: { name: { startsWith: P } }, select: { id: true } })) await deleteSchedule(s.id);
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  await db.auditLog.deleteMany({ where: { actorId: { in: users.map((u) => u.id) } } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
}

const task = (name: string): MaintenanceInput => ({
  name: `${P}${name}`,
  kind: "TASK",
  subject: `${P}${name} run`,
  requesterId: techId,
  technicianId: techId,
  startsAt: new Date(Date.now() + 86_400_000),
  recurrence: "DAILY",
  interval: 1,
  timeZone: "UTC",
});

beforeAll(async () => {
  await cleanup();
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P255 Tech", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("maintenance ID settings", () => {
  it("move a kind's next number forward, and the next schedule of that kind takes it", async () => {
    const before = await maintenanceNumbering();
    const target = Math.max(before.TASK.next, before.TASK.highestUsed + 1) + 40;
    expect(await setNextMaintenanceNumber("TASK", String(target))).toEqual({ ok: true, next: target });
    const after = await maintenanceNumbering();
    expect(after.TASK.next).toBeGreaterThanOrEqual(target);
    // The other kinds are untouched.
    expect(after.REQUEST.next).toBeGreaterThanOrEqual(before.REQUEST.next);
    expect(after.CHANGE.next).toBe(before.CHANGE.next);
    const s = await saveSchedule(null, task("Fans"), techId);
    expect(s.number).toBeGreaterThanOrEqual(target);
    expect(maintenanceRef(s, prefixesOf({ requestPrefix: "RQM-", changePrefix: "CHM-", taskPrefix: "JOB-" }))).toBe(`JOB-${s.number}`);
  });

  it("refuse a number behind the sequence or already used, and anything but a whole number", async () => {
    const now = await maintenanceNumbering();
    expect(await setNextMaintenanceNumber("TASK", String(now.TASK.highestUsed))).toEqual({ error: expect.stringMatching(/ or higher: numbers only move forward/) });
    expect(await setNextMaintenanceNumber("TASK", String(now.TASK.next - 1))).toEqual({ error: expect.stringMatching(/ or higher/) });
    expect(await setNextMaintenanceNumber("TASK", "12a")).toEqual({ error: "Enter a whole number." });
    // The number already next is accepted and nothing moves.
    expect(await setNextMaintenanceNumber("TASK", String(now.TASK.next))).toEqual({ ok: true, next: now.TASK.next });
    expect((await maintenanceNumbering()).TASK.next).toBe(now.TASK.next);
  });

  it("keep the reference's prefixes by default, up to 10 characters", () => {
    expect(SETTINGS.maintenance.parse({})).toEqual({ requestPrefix: "RQM-", changePrefix: "CHM-", taskPrefix: "TKM-" });
    expect(SETTINGS.maintenance.safeParse({ requestPrefix: "MAINTENANCE-" }).success).toBe(false);
  });
});
