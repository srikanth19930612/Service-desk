// Phase 152: maintenance schedules are numbered per kind, log each run with the record it raised
// (or why not), show Failed until a run succeeds or the schedule is saved, and work out the next
// run from now when activated. The migration's backfill of earlier runs is checked too.
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { maintenanceRef, maintenanceState } from "@/lib/maintenance/list";
import { deleteSchedule, generateNow, runDueMaintenance, saveSchedule, setScheduleActive, type MaintenanceInput } from "@/lib/maintenance/service";

const MARK = "@p152.int.test";
const P = "INTP152 ";
let requesterId = "";
let techId = "";

async function cleanup() {
  const users = await db.user.findMany({ where: { email: { endsWith: MARK } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  const reqs = await db.request.findMany({ where: { requesterId: { in: ids } }, select: { id: true } });
  const acts = await db.activity.findMany({ where: { title: { startsWith: P } }, select: { id: true } });
  const schedules = await db.maintenanceSchedule.findMany({ where: { name: { startsWith: P } }, select: { id: true } });
  const all = [...reqs, ...acts, ...schedules].map((r) => r.id);
  await db.auditLog.deleteMany({ where: { entityId: { in: all } } });
  await db.emailMessage.deleteMany({ where: { entityId: { in: all } } });
  await db.notification.deleteMany({ where: { userId: { in: ids } } });
  await db.request.deleteMany({ where: { id: { in: reqs.map((r) => r.id) } } });
  await db.activity.deleteMany({ where: { id: { in: acts.map((a) => a.id) } } });
  for (const s of schedules) await deleteSchedule(s.id);
  await db.user.deleteMany({ where: { id: { in: ids } } });
}

const base = (name: string, over: Partial<MaintenanceInput> = {}): MaintenanceInput => ({
  name: `${P}${name}`,
  kind: "REQUEST",
  subject: `${P}${name} run`,
  requesterId,
  startsAt: new Date(Date.now() + 86_400_000),
  recurrence: "DAILY",
  interval: 1,
  timeZone: "UTC",
  ...over,
});

beforeAll(async () => {
  await cleanup();
  requesterId = (await db.user.create({ data: { email: `req${MARK}`, name: "P152 Requester" } })).id;
  techId = (await db.user.create({ data: { email: `tech${MARK}`, name: "P152 Tech", userType: "TECHNICIAN" } })).id;
});

afterAll(async () => {
  await cleanup();
  await db.$disconnect();
});

describe("maintenance numbers and runs", () => {
  it("numbers each kind on its own, and renumbers a schedule moved to another kind", async () => {
    const a = await saveSchedule(null, base("Backups"), techId);
    const b = await saveSchedule(null, base("Patching"), techId);
    const t = await saveSchedule(null, base("Fans", { kind: "TASK", technicianId: techId }), techId);
    expect(b.number).toBe(a.number + 1);
    expect([maintenanceRef(a).startsWith("RQM-"), maintenanceRef(t).startsWith("TKM-")]).toEqual([true, true]);
    // Moved to tasks, it takes the next task number; a plain save keeps its number.
    const moved = await saveSchedule(b.id, base("Patching", { kind: "TASK", technicianId: techId }), techId);
    expect([moved.kind, moved.number]).toEqual(["TASK", t.number + 1]);
    const again = await saveSchedule(b.id, base("Patching", { kind: "TASK", technicianId: techId, subject: `${P}Patch it` }), techId);
    expect(again.number).toBe(moved.number);
  });

  it("logs the record each run raises, and a failed run until one succeeds or the schedule is saved", async () => {
    const s = await saveSchedule(null, base("Rotate logs"), techId);
    await generateNow(s.id, techId);
    const raised = await db.request.findFirstOrThrow({ where: { requesterId, subject: `${P}Rotate logs run` } });
    const [run] = await db.maintenanceRun.findMany({ where: { scheduleId: s.id } });
    expect([run.ok, run.manual, run.recordType, run.recordId, run.recordNumber]).toEqual([true, true, "REQUEST", raised.id, raised.number]);

    // A task for someone no longer active cannot be raised: the run fails and the schedule shows it.
    const leaver = await db.user.create({ data: { email: `leaver${MARK}`, name: "P152 Leaver", userType: "TECHNICIAN" } });
    const task = await saveSchedule(null, base("Check the UPS", { kind: "TASK", technicianId: leaver.id }), techId);
    await db.user.update({ where: { id: leaver.id }, data: { isActive: false } });
    await db.maintenanceSchedule.update({ where: { id: task.id }, data: { nextRunAt: new Date(Date.now() - 60_000) } });
    await runDueMaintenance(new Date(), 100);
    let after = await db.maintenanceSchedule.findUniqueOrThrow({ where: { id: task.id }, include: { runs: true } });
    expect([maintenanceState(after), after.runs.length, after.runs[0].ok, Boolean(after.runs[0].error)]).toEqual(["failed", 1, false, true]);
    // Generate now fails the same way and is logged too (past the guard against a double click).
    await db.maintenanceSchedule.update({ where: { id: task.id }, data: { lastRunAt: new Date(Date.now() - 60_000) } });
    await expect(generateNow(task.id, techId)).rejects.toThrow();
    expect(await db.maintenanceRun.count({ where: { scheduleId: task.id, manual: true, ok: false } })).toBe(1);
    // Saving with an active owner clears it; the next run succeeds.
    await saveSchedule(task.id, base("Check the UPS", { kind: "TASK", technicianId: techId }), techId);
    after = await db.maintenanceSchedule.findUniqueOrThrow({ where: { id: task.id }, include: { runs: true } });
    expect(maintenanceState(after)).toBe("active");
    await db.maintenanceSchedule.update({ where: { id: task.id }, data: { lastRunAt: new Date(Date.now() - 60_000) } });
    await generateNow(task.id, techId);
    const ok = await db.maintenanceRun.findFirstOrThrow({ where: { scheduleId: task.id, ok: true } });
    expect((await db.activity.findUniqueOrThrow({ where: { id: ok.recordId! } })).title).toBe(`${P}Check the UPS run`);
  });

  it("works out the next run from now when activated", async () => {
    const s = await saveSchedule(null, base("Clean filters", { startsAt: new Date(Date.now() + 3_600_000) }), techId);
    await setScheduleActive(s.id, false, techId);
    expect(maintenanceState(await db.maintenanceSchedule.findUniqueOrThrow({ where: { id: s.id } }))).toBe("suspended");
    // While suspended its first run passed.
    await db.maintenanceSchedule.update({ where: { id: s.id }, data: { startsAt: new Date(Date.now() - 2 * 86_400_000 + 3_600_000), nextRunAt: new Date(Date.now() - 86_400_000) } });
    const back = await setScheduleActive(s.id, true, techId);
    expect(back.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    expect(await db.auditLog.count({ where: { entityId: s.id, action: { in: ["maintenance.suspended", "maintenance.activated"] } } })).toBe(2);
  });
});

describe("the migration's backfill", () => {
  it("turns earlier run history into runs with their records", async () => {
    const sql = readFileSync(path.join(process.cwd(), "prisma/migrations/20261124000000_phase152_maintenance_runs/migration.sql"), "utf8");
    const insert = sql.slice(sql.indexOf('INSERT INTO "MaintenanceRun"'), sql.indexOf("-- A schedule whose last run failed"));
    const failedFlag = sql.slice(sql.indexOf('UPDATE "MaintenanceSchedule" m SET "lastRunFailed"'));
    const req = await saveSchedule(null, base("Old backups"), techId);
    const task = await saveSchedule(null, base("Old fans", { kind: "TASK", technicianId: techId }), techId);
    await generateNow(req.id, techId);
    const raised = await db.request.findFirstOrThrow({ where: { requesterId, subject: `${P}Old backups run` } });
    const act = await db.activity.create({ data: { title: `${P}Old fans run`, ownerId: techId } });
    const rollback = new Error("rollback");
    let seen: { scheduleId: string; ok: boolean; manual: boolean; recordId: string | null; recordNumber: number | null; error: string | null }[] = [];
    let failed: boolean[] = [];
    await db
      .$transaction(async (tx) => {
        // As before this phase: no runs, only the schedules' history.
        await tx.maintenanceRun.deleteMany({ where: { scheduleId: { in: [req.id, task.id] } } });
        await tx.auditLog.create({ data: { actorType: "system", action: "maintenance.run", entityType: "MaintenanceSchedule", entityId: task.id, changes: { detail: `Raised task "${act.title}"` }, createdAt: act.createdAt } });
        await tx.auditLog.create({ data: { actorType: "system", action: "maintenance.failed", entityType: "MaintenanceSchedule", entityId: task.id, changes: { detail: "The owner is not active." }, createdAt: new Date(act.createdAt.getTime() + 60_000) } });
        await tx.$executeRawUnsafe(insert);
        await tx.$executeRawUnsafe(failedFlag);
        seen = await tx.maintenanceRun.findMany({ where: { scheduleId: { in: [req.id, task.id] } }, orderBy: { ranAt: "asc" } });
        const flags = await tx.maintenanceSchedule.findMany({ where: { id: { in: [req.id, task.id] } }, select: { id: true, lastRunFailed: true } });
        failed = [req.id, task.id].map((id) => flags.find((f) => f.id === id)!.lastRunFailed);
        throw rollback;
      })
      .catch((e) => {
        if (e !== rollback) throw e;
      });
    const of = (id: string) => seen.filter((r) => r.scheduleId === id).map((r) => [r.ok, r.manual, r.recordId, r.recordNumber, r.error]);
    expect(of(req.id)).toEqual([[true, true, raised.id, raised.number, null]]);
    expect(of(task.id)).toEqual([
      [true, false, act.id, null, null],
      [false, false, null, null, "The owner is not active."],
    ]);
    // Only the task's last run failed.
    expect(failed).toEqual([false, true]);
  });
});
