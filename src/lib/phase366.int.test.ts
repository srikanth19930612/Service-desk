// Phase 366: Setup > Backups. The schedule, days kept and folder an administrator saves (a folder
// outside BACKUP_FOLDERS and a week without a day refused), "Back up now" (one at a time), the
// worker's queueing of each scheduled time once, and the clean-up of backups the server's timer
// never took or never finished. System status follows the schedule and the timer.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { backupTimerSeen, queueScheduledBackup, requestBackupNow, saveBackupSettings, timerState, type BackupSettingsInput } from "@/lib/backups/service";
import { db } from "@/lib/db";
import { gatherChecks } from "@/lib/monitoring/gather";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p366.int.test";
let admin = { id: "" };
let jobsBefore: number[] = [];
let keptSettings: { key: string; value: unknown }[] = [];
const envBefore = process.env.BACKUP_FOLDERS;
/** Phase 382: the off-site copy, off (the default). */
const NO_OFFSITE = { offsite: false, offsiteAccount: "", offsiteContainer: "servicedesk-backups" };

const form = (over: Partial<BackupSettingsInput> = {}): BackupSettingsInput => ({ enabled: true, frequency: "daily", weekdays: [], time: "02:15", keepDays: 14, folder: "", ...over });

async function clearJobs() {
  await db.backupJob.deleteMany({ where: { id: { notIn: jobsBefore } } });
}

beforeAll(async () => {
  jobsBefore = (await db.backupJob.findMany({ select: { id: true } })).map((j) => j.id);
  keptSettings = (await db.setting.findMany({ where: { key: { in: ["backups", "backupTimer"] } } })).map((s) => ({ key: s.key, value: s.value }));
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  admin = await db.user.create({ data: { email: `admin${MARK}`, name: "P366 admin", userType: "TECHNICIAN" } });
});

beforeEach(async () => {
  process.env.BACKUP_FOLDERS = "/mnt/backups";
  await clearJobs();
  await db.setting.deleteMany({ where: { key: { in: ["backups", "backupTimer"] } } });
});

afterAll(async () => {
  if (envBefore === undefined) delete process.env.BACKUP_FOLDERS;
  else process.env.BACKUP_FOLDERS = envBefore;
  await clearJobs();
  await db.setting.deleteMany({ where: { key: { in: ["backups", "backupTimer"] } } });
  for (const s of keptSettings) await db.setting.create({ data: { key: s.key, value: s.value as never } });
  await db.auditLog.deleteMany({ where: { actorId: admin.id } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
});

describe("saving the backup settings", () => {
  it("refuses a folder outside the allowed ones, a week without a day and an unusable time or count", async () => {
    const outside = await saveBackupSettings(form({ folder: "/home/someone" }), admin);
    expect(outside).toMatchObject({ ok: false, fieldErrors: { folder: [expect.stringContaining("inside one the server allows: /mnt/backups")] } });
    const system = await saveBackupSettings(form({ folder: "/etc/backups" }), admin);
    expect(system.ok).toBe(false);
    const noDay = await saveBackupSettings(form({ frequency: "weekly", weekdays: [] }), admin);
    expect(noDay).toMatchObject({ ok: false, fieldErrors: { weekdays: ["Choose at least one day."] } });
    const bad = await saveBackupSettings(form({ time: "25:00", keepDays: "0" }), admin);
    expect(bad).toMatchObject({ ok: false, fieldErrors: { time: [expect.any(String)], keepDays: [expect.any(String)] } });
    // Nothing was saved.
    expect(await db.setting.findUnique({ where: { key: "backups" } })).toBeNull();
  });

  it("refuses every other folder when the server allows none", async () => {
    delete process.env.BACKUP_FOLDERS;
    const r = await saveBackupSettings(form({ folder: "/mnt/backups" }), admin);
    expect(r).toMatchObject({ ok: false, fieldErrors: { folder: [expect.stringContaining("only in the installation's own backups folder")] } });
    expect((await saveBackupSettings(form({ folder: "" }), admin)).ok).toBe(true);
  });

  it("saves the schedule, normalises the folder, records who changed it, and counts a changed schedule from now", async () => {
    const t0 = new Date("2026-12-01T10:00:00Z");
    const r = await saveBackupSettings(form({ frequency: "weekly", weekdays: ["5", "1", "1"], time: "23:30", keepDays: "30", folder: " /mnt/backups/servicedesk/ " }), admin, t0);
    expect(r.ok).toBe(true);
    const s = await getSetting("backups");
    expect(s).toMatchObject({ enabled: true, frequency: "weekly", weekdays: [1, 5], time: "23:30", keepDays: 30, folder: "/mnt/backups/servicedesk", since: t0.toISOString() });
    const entry = await db.auditLog.findFirst({ where: { actorId: admin.id, entityType: "Setting.backups" }, orderBy: { createdAt: "desc" } });
    expect(entry?.changes).toMatchObject({ frequency: "weekly", keepDays: 30, folder: "/mnt/backups/servicedesk" });

    // Only the days kept changed: the schedule still counts from t0.
    await saveBackupSettings(form({ frequency: "weekly", weekdays: [1, 5], time: "23:30", keepDays: 60, folder: "/mnt/backups/servicedesk" }), admin, new Date("2026-12-05T10:00:00Z"));
    expect((await getSetting("backups")).since).toBe(t0.toISOString());
    // A new time: counted from then.
    const t2 = new Date("2026-12-06T10:00:00Z");
    await saveBackupSettings(form({ frequency: "weekly", weekdays: [1, 5], time: "22:00", keepDays: 60, folder: "/mnt/backups/servicedesk" }), admin, t2);
    expect((await getSetting("backups")).since).toBe(t2.toISOString());
    // Daily keeps the chosen days for later.
    await saveBackupSettings(form({ frequency: "daily", weekdays: [], time: "22:00" }), admin);
    expect((await getSetting("backups")).weekdays).toEqual([1, 5]);
  });
});

describe("Back up now", () => {
  it("asks for one backup with the saved folder and days kept, and refuses another while it waits or runs", async () => {
    await saveBackupSettings(form({ keepDays: 21, folder: "/mnt/backups/sd" }), admin);
    const r = await requestBackupNow(admin);
    expect(r.ok).toBe(true);
    const job = await db.backupJob.findUniqueOrThrow({ where: { id: (r as { id: number }).id } });
    expect(job).toMatchObject({ trigger: "manual", status: "PENDING", requestedById: admin.id, folder: "/mnt/backups/sd", keepDays: 21, slotAt: null });
    expect(await db.auditLog.count({ where: { actorId: admin.id, action: "backup.requested", entityId: String(job.id) } })).toBe(1);

    expect(await requestBackupNow(admin)).toEqual({ ok: false, error: expect.stringContaining("already waiting") });
    await db.backupJob.update({ where: { id: job.id }, data: { status: "RUNNING", startedAt: new Date() } });
    expect(await requestBackupNow(admin)).toEqual({ ok: false, error: expect.stringContaining("running now") });
    await db.backupJob.update({ where: { id: job.id }, data: { status: "DONE", finishedAt: new Date(), runName: "20261211T000000Z" } });
    expect((await requestBackupNow(admin)).ok).toBe(true);
  });
});

describe("the worker's turn", () => {
  it("queues each scheduled time once, after it passes, with the folder and days kept as saved", async () => {
    // Every day at 00:00 in the desk's zone, saved two days ago: at most a day ago it was due.
    await saveSetting("backups", { ...NO_OFFSITE, enabled: true, frequency: "daily", weekdays: [], time: "00:00", keepDays: 9, folder: "/mnt/backups", since: new Date(Date.now() - 2 * 86_400_000).toISOString() });
    // (The dev worker's own turn may queue it first: either way there is one.)
    await queueScheduledBackup();
    const jobs = await db.backupJob.findMany({ where: { id: { notIn: jobsBefore } } });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ trigger: "schedule", status: "PENDING", folder: "/mnt/backups", keepDays: 9, requestedById: null });
    expect(jobs[0].slotAt!.getTime()).toBeLessThanOrEqual(Date.now());
    expect(Date.now() - jobs[0].slotAt!.getTime()).toBeLessThan(86_400_000 + 60_000);
    // Again, and once it is done: still one for that time.
    expect((await queueScheduledBackup()).queued).toBe(false);
    await db.backupJob.update({ where: { id: jobs[0].id }, data: { status: "DONE" } });
    expect((await queueScheduledBackup()).queued).toBe(false);
    expect(await db.backupJob.count({ where: { id: { notIn: jobsBefore } } })).toBe(1);
  });

  it("queues nothing while off, or before the first time after the schedule was saved", async () => {
    await saveSetting("backups", { ...NO_OFFSITE, enabled: false, frequency: "daily", weekdays: [], time: "00:00", keepDays: 14, folder: "", since: new Date(Date.now() - 2 * 86_400_000).toISOString() });
    expect((await queueScheduledBackup()).queued).toBe(false);
    await saveSetting("backups", { ...NO_OFFSITE, enabled: true, frequency: "daily", weekdays: [], time: "00:00", keepDays: 14, folder: "", since: new Date().toISOString() });
    expect((await queueScheduledBackup()).queued).toBe(false);
    expect(await db.backupJob.count({ where: { id: { notIn: jobsBefore } } })).toBe(0);
  });

  it("closes backups the timer never took within a day, or never finished within 12 hours", async () => {
    const now = new Date();
    const stale = await db.backupJob.create({ data: { trigger: "manual", requestedAt: new Date(now.getTime() - 25 * 3_600_000), keepDays: 14 } });
    const fresh = await db.backupJob.create({ data: { trigger: "manual", requestedAt: new Date(now.getTime() - 3_600_000), keepDays: 14 } });
    const stuck = await db.backupJob.create({ data: { trigger: "manual", status: "RUNNING", startedAt: new Date(now.getTime() - 13 * 3_600_000), keepDays: 14 } });
    // (The dev worker's own turn may close them first: the outcome is the same.)
    await queueScheduledBackup(now);
    expect(await db.backupJob.findUniqueOrThrow({ where: { id: stale.id } })).toMatchObject({ status: "EXPIRED", error: expect.stringContaining("did not pick this backup up") });
    expect((await db.backupJob.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe("PENDING");
    expect(await db.backupJob.findUniqueOrThrow({ where: { id: stuck.id } })).toMatchObject({ status: "FAILED", error: expect.stringContaining("12 hours") });
  });
});

describe("the server's backup timer and System status", () => {
  it("reads the timer's check-in and calls it late after 15 minutes", async () => {
    expect(await backupTimerSeen()).toBeNull();
    expect(timerState(null)).toBe("never");
    const seen = new Date(Date.now() - 20 * 60_000);
    await saveSetting("backupTimer", { lastSeenAt: seen.toISOString() });
    expect((await backupTimerSeen())?.toISOString()).toBe(seen.toISOString());
    expect(timerState(seen)).toBe("late");
    expect(timerState(new Date())).toBe("ok");
  });

  it("in production, a schedule without a working timer is a problem", async () => {
    const backups = async () => (await gatherChecks(new Date(), { NODE_ENV: "production" })).find((c) => c.key === "backups")!;
    await saveSetting("backups", { ...NO_OFFSITE, enabled: true, frequency: "weekly", weekdays: [1], time: "02:15", keepDays: 14, folder: "", since: new Date().toISOString() });
    expect(await backups()).toMatchObject({ state: "problem", detail: expect.stringContaining("has never checked in") });
    await saveSetting("backupTimer", { lastSeenAt: new Date(Date.now() - 60 * 60_000).toISOString() });
    expect((await backups()).detail).toContain("last checked in 1 hour ago");
    await saveSetting("backupTimer", { lastSeenAt: new Date().toISOString() });
    expect((await backups()).detail).not.toContain("backup timer");
  });
});
