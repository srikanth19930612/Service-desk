// Phase 382: off-site copies set in Setup > Backups. The destination is checked against the
// accounts the server's owner allows (BACKUP_OFFSITE_ACCOUNTS), kept on each backup as it was when
// asked for, and a copy the timer left running is closed. The copy itself is made by the server's
// backup timer (scripts/backup.sh --queue), tried with stand-ins for docker compose and the Azure CLI.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { queueScheduledBackup, requestBackupNow, saveBackupSettings, type BackupSettingsInput } from "@/lib/backups/service";
import { db } from "@/lib/db";
import { getSetting, saveSetting } from "@/lib/settings";

const MARK = "@p382.int.test";
const HOUR = 3_600_000;
let admin = { id: "" };
let jobsBefore: number[] = [];
let keptSettings: { key: string; value: unknown }[] = [];
const envBefore = { folders: process.env.BACKUP_FOLDERS, accounts: process.env.BACKUP_OFFSITE_ACCOUNTS };

const form = (over: Partial<BackupSettingsInput> = {}): BackupSettingsInput => ({
  enabled: false,
  frequency: "daily",
  weekdays: [],
  time: "02:15",
  keepDays: 14,
  folder: "",
  offsite: true,
  offsiteAccount: "sdbackups",
  offsiteContainer: "servicedesk-backups",
  ...over,
});

const clearJobs = () => db.backupJob.deleteMany({ where: { id: { notIn: jobsBefore } } });
const restoreEnv = (key: "BACKUP_FOLDERS" | "BACKUP_OFFSITE_ACCOUNTS", value: string | undefined) => {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
};

beforeAll(async () => {
  jobsBefore = (await db.backupJob.findMany({ select: { id: true } })).map((j) => j.id);
  keptSettings = (await db.setting.findMany({ where: { key: "backups" } })).map((s) => ({ key: s.key, value: s.value }));
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
  admin = await db.user.create({ data: { email: `admin${MARK}`, name: "P382 admin", userType: "TECHNICIAN" } });
});

beforeEach(async () => {
  delete process.env.BACKUP_FOLDERS;
  process.env.BACKUP_OFFSITE_ACCOUNTS = "sdbackups:sdarchive";
  await clearJobs();
  await db.setting.deleteMany({ where: { key: "backups" } });
});

afterAll(async () => {
  restoreEnv("BACKUP_FOLDERS", envBefore.folders);
  restoreEnv("BACKUP_OFFSITE_ACCOUNTS", envBefore.accounts);
  await clearJobs();
  await db.setting.deleteMany({ where: { key: "backups" } });
  for (const s of keptSettings) await db.setting.create({ data: { key: s.key, value: s.value as never } });
  await db.auditLog.deleteMany({ where: { actorId: admin.id } });
  await db.user.deleteMany({ where: { email: { endsWith: MARK } } });
});

describe("the off-site destination in Setup > Backups", () => {
  it("is off by default", async () => {
    expect(await getSetting("backups")).toMatchObject({ offsite: false, offsiteAccount: "", offsiteContainer: "servicedesk-backups" });
  });

  it("refuses an account the server does not list, every account when it lists none, and a bad container, saving nothing", async () => {
    expect(await saveBackupSettings(form({ offsiteAccount: "elsewhere" }), admin)).toMatchObject({ ok: false, fieldErrors: { offsiteAccount: ["Choose a storage account the server allows: sdbackups, sdarchive."] } });
    expect(await saveBackupSettings(form({ offsiteContainer: "Bad--Name" }), admin)).toMatchObject({ ok: false, fieldErrors: { offsiteContainer: [expect.stringContaining("3 to 63 lowercase")] } });
    delete process.env.BACKUP_OFFSITE_ACCOUNTS;
    expect(await saveBackupSettings(form(), admin)).toMatchObject({ ok: false, fieldErrors: { offsiteAccount: [expect.stringContaining("allows no off-site copy yet")] } });
    expect(await db.setting.findUnique({ where: { key: "backups" } })).toBeNull();
    // Switched off, the destination is not checked.
    expect((await saveBackupSettings(form({ offsite: false, offsiteAccount: "" }), admin)).ok).toBe(true);
  });

  it("saves an allowed destination, in lowercase, and records it", async () => {
    const r = await saveBackupSettings(form({ offsiteAccount: " SDArchive ", offsiteContainer: "Nightly-Copies" }), admin);
    expect(r.ok).toBe(true);
    expect(await getSetting("backups")).toMatchObject({ offsite: true, offsiteAccount: "sdarchive", offsiteContainer: "nightly-copies" });
    const entry = await db.auditLog.findFirst({ where: { actorId: admin.id, entityType: "Setting.backups" }, orderBy: { createdAt: "desc" } });
    expect(entry?.changes).toMatchObject({ offsite: true, offsiteAccount: "sdarchive", offsiteContainer: "nightly-copies" });
  });
});

describe("each backup keeps its destination", () => {
  it("Back up now keeps the destination saved, and none when the copy is off", async () => {
    await saveBackupSettings(form(), admin);
    const on = await requestBackupNow(admin);
    const job = await db.backupJob.findUniqueOrThrow({ where: { id: (on as { id: number }).id } });
    expect(job).toMatchObject({ offsiteAccount: "sdbackups", offsiteContainer: "servicedesk-backups", offsiteStatus: null });
    expect(await db.auditLog.findFirst({ where: { action: "backup.requested", entityId: String(job.id) }, select: { changes: true } })).toMatchObject({ changes: { offsite: "sdbackups/servicedesk-backups" } });

    await clearJobs();
    await saveBackupSettings(form({ offsite: false }), admin);
    const off = await requestBackupNow(admin);
    expect(await db.backupJob.findUniqueOrThrow({ where: { id: (off as { id: number }).id } })).toMatchObject({ offsiteAccount: null, offsiteContainer: null, offsiteStatus: null });
  });

  it("an account the owner has since removed is not used, and the backup says why", async () => {
    await saveBackupSettings(form(), admin);
    process.env.BACKUP_OFFSITE_ACCOUNTS = "sdarchive";
    const r = await requestBackupNow(admin);
    const job = await db.backupJob.findUniqueOrThrow({ where: { id: (r as { id: number }).id } });
    expect(job).toMatchObject({ offsiteAccount: null, offsiteStatus: "FAILED", offsiteError: "No off-site copy: Choose a storage account the server allows: sdarchive." });
  });

  it("a scheduled backup keeps it too", async () => {
    await saveSetting("backups", { enabled: true, frequency: "daily", weekdays: [], time: "00:00", keepDays: 9, folder: "", since: new Date(Date.now() - 2 * 86_400_000).toISOString(), offsite: true, offsiteAccount: "sdbackups", offsiteContainer: "servicedesk-backups" });
    const turn = await queueScheduledBackup();
    expect(turn.queued).toBe(true);
    const job = await db.backupJob.findFirstOrThrow({ where: { trigger: "schedule", id: { notIn: jobsBefore } } });
    expect(job).toMatchObject({ offsiteAccount: "sdbackups", offsiteContainer: "servicedesk-backups" });
  });
});

describe("the worker's turn", () => {
  it("closes a copy still running after 12 hours, and leaves a newer one", async () => {
    const now = new Date();
    const old = await db.backupJob.create({ data: { trigger: "manual", status: "DONE", keepDays: 14, offsiteAccount: "sdbackups", offsiteContainer: "c1c", offsiteStatus: "RUNNING", offsiteStartedAt: new Date(now.getTime() - 13 * HOUR) } });
    const fresh = await db.backupJob.create({ data: { trigger: "manual", status: "DONE", keepDays: 14, offsiteAccount: "sdbackups", offsiteContainer: "c1c", offsiteStatus: "RUNNING", offsiteStartedAt: new Date(now.getTime() - HOUR) } });
    const turn = await queueScheduledBackup(now);
    expect(turn.copiesStopped).toBe(1);
    expect(await db.backupJob.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ offsiteStatus: "FAILED", offsiteError: expect.stringContaining("did not finish within 12 hours") });
    expect(await db.backupJob.findUniqueOrThrow({ where: { id: fresh.id } })).toMatchObject({ offsiteStatus: "RUNNING", offsiteError: null });
  });
});
