// Phase 366: Setup > Backups. The schedule and folder an administrator chooses, "Back up now",
// and the jobs the server's backup timer (scripts/backup.sh --queue) takes and reports on.
import * as z from "zod";
import { Prisma } from "@/generated/prisma/client";
import { audit } from "@/lib/audit";
import { db } from "@/lib/db";
import { LIMITS } from "@/lib/monitoring/checks";
import { getSetting, saveSetting, type SettingValue } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";
import { allowedBackupRoots, allowedOffsiteAccounts, backupFolderError, latestSlot, minKeepDays, normaliseBackupFolder, offsiteErrors, TIME_PATTERN } from "./schedule";

export type BackupSettings = SettingValue<"backups">;
export type BackupJobStatus = "PENDING" | "RUNNING" | "DONE" | "FAILED" | "EXPIRED";

export const JOB_STATUS_LABEL: Record<BackupJobStatus, string> = {
  PENDING: "Waiting for the server",
  RUNNING: "Running",
  DONE: "Done",
  FAILED: "Failed",
  EXPIRED: "Not picked up",
};

/** The timer checks in every five minutes: quiet for longer than this, it is late. */
export const TIMER_LATE_MS = LIMITS.backupTimerLateMinutes * 60_000;
/** A backup still waiting after this was never picked up: the timer is not running. */
export const PENDING_EXPIRES_MS = 24 * 60 * 60_000;
/** A backup still running after this stopped without saying so. */
export const RUNNING_EXPIRES_MS = 12 * 60 * 60_000;

const form = z.object({
  enabled: z.boolean(),
  frequency: z.enum(["daily", "weekly"], { message: "Choose how often." }),
  weekdays: z.array(z.coerce.number().int().min(0).max(6)),
  time: z.string().trim().regex(TIME_PATTERN, "Give a time such as 02:15."),
  keepDays: z.coerce.number({ message: "Give a number of days." }).int("Give a whole number of days.").min(1, "Keep backups for at least 1 day.").max(3650, "Keep backups for 3650 days at most."),
  folder: z.string(),
  offsite: z.boolean().optional(),
  offsiteAccount: z.string().optional(),
  offsiteContainer: z.string().optional(),
});

export type BackupSettingsInput = z.input<typeof form>;
type Actor = { id: string };
type Result = { ok: true; settings: BackupSettings } | { ok: false; fieldErrors: Record<string, string[]> };

/** Saves the schedule, the days kept and the folder. A changed schedule counts from now: a time already passed today waits for its next turn. */
export async function saveBackupSettings(input: BackupSettingsInput, actor: Actor, now = new Date()): Promise<Result> {
  const parsed = form.safeParse(input);
  const fieldErrors: Record<string, string[]> = parsed.success ? {} : (z.flattenError(parsed.error).fieldErrors as Record<string, string[]>);
  const fewest = minKeepDays();
  if (parsed.success && parsed.data.keepDays < fewest) fieldErrors.keepDays = [`Keep backups for at least ${fewest} days. The server's owner sets this limit (BACKUP_MIN_KEEP_DAYS).`];
  const folder = normaliseBackupFolder(String(input.folder ?? ""));
  const folderError = backupFolderError(String(input.folder ?? ""), allowedBackupRoots());
  if (folderError) fieldErrors.folder = [folderError];
  if (parsed.success && parsed.data.frequency === "weekly" && parsed.data.weekdays.length === 0) fieldErrors.weekdays = ["Choose at least one day."];
  // Phase 382: the off-site destination, checked only when the copy is switched on.
  const offsiteAccount = String(input.offsiteAccount ?? "").trim().toLowerCase().slice(0, 64);
  const offsiteContainer = String(input.offsiteContainer ?? "").trim().toLowerCase().slice(0, 64) || "servicedesk-backups";
  if (input.offsite) {
    const errors = offsiteErrors(offsiteAccount, offsiteContainer, allowedOffsiteAccounts());
    if (errors.offsiteAccount) fieldErrors.offsiteAccount = [errors.offsiteAccount];
    if (errors.offsiteContainer) fieldErrors.offsiteContainer = [errors.offsiteContainer];
  }
  if (!parsed.success || Object.keys(fieldErrors).length) return { ok: false, fieldErrors };

  const before = await getSetting("backups");
  const d = parsed.data;
  const weekdays = [...new Set(d.weekdays)].sort((a, b) => a - b);
  const sameSchedule = before.enabled === d.enabled && before.frequency === d.frequency && before.time === d.time && (d.frequency === "daily" || before.weekdays.join() === weekdays.join());
  const settings: BackupSettings = {
    enabled: d.enabled,
    frequency: d.frequency,
    // Daily keeps the last chosen days, so switching back to weekly finds them.
    weekdays: d.frequency === "weekly" ? weekdays : before.weekdays,
    time: d.time,
    keepDays: d.keepDays,
    folder,
    since: sameSchedule && before.since ? before.since : now.toISOString(),
    offsite: Boolean(input.offsite),
    offsiteAccount,
    offsiteContainer,
  };
  await saveSetting("backups", settings);
  const { since: _since, ...shown } = settings;
  void _since;
  await audit({ actorId: actor.id, action: "update", entityType: "Setting.backups", changes: shown });
  return { ok: true, settings };
}

/**
 * Phase 382: the off-site destination a backup asked for now keeps, or nothing when the copy is off.
 * Checked again against BACKUP_OFFSITE_ACCOUNTS: an account the owner has since removed is not used,
 * and the backup says why its copy was not made.
 */
function offsiteOf(s: BackupSettings): Prisma.BackupJobUncheckedCreateInput extends infer T ? Partial<T> : never {
  if (!s.offsite) return {};
  const errors = offsiteErrors(s.offsiteAccount, s.offsiteContainer, allowedOffsiteAccounts());
  const reason = errors.offsiteAccount ?? errors.offsiteContainer;
  if (reason) return { offsiteStatus: "FAILED", offsiteError: `No off-site copy: ${reason}` };
  return { offsiteAccount: s.offsiteAccount, offsiteContainer: s.offsiteContainer };
}

/** The off-site copy's outcome as the Backups page shows it. */
export const OFFSITE_STATUS_LABEL: Record<string, string> = { RUNNING: "Copying", DONE: "Copied", FAILED: "Copy failed" };

/** A backup now, with the folder and days kept as saved. One at a time: refused while one waits or runs. */
export async function requestBackupNow(actor: Actor): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const busy = await db.backupJob.findFirst({ where: { status: { in: ["PENDING", "RUNNING"] } }, select: { status: true } });
  if (busy) return { ok: false, error: busy.status === "RUNNING" ? "A backup is running now. Wait for it to finish." : "A backup is already waiting for the server. Wait for it to start." };
  const s = await getSetting("backups");
  // A number saved before the limit, or under a lower one, counts as the limit.
  const keepDays = Math.max(s.keepDays, minKeepDays());
  const job = await db.backupJob.create({ data: { trigger: "manual", requestedById: actor.id, folder: s.folder, keepDays, ...offsiteOf(s) } });
  await audit({
    actorId: actor.id,
    action: "backup.requested",
    entityType: "BackupJob",
    entityId: String(job.id),
    changes: { folder: s.folder || "backups", keepDays, ...(s.offsite ? { offsite: `${s.offsiteAccount}/${s.offsiteContainer}` } : {}) },
  });
  return { ok: true, id: job.id };
}

/**
 * The worker's turn (every five minutes): backups left waiting or running too long are closed with
 * the reason, and the newest scheduled time, once passed, is queued once.
 */
export async function queueScheduledBackup(now = new Date()) {
  const expired = await db.backupJob.updateMany({
    where: { status: "PENDING", requestedAt: { lt: new Date(now.getTime() - PENDING_EXPIRES_MS) } },
    data: { status: "EXPIRED", finishedAt: now, error: "The server's backup timer did not pick this backup up within a day. Check that it is installed (docs/DEPLOYMENT.md, Backups)." },
  });
  const stopped = await db.backupJob.updateMany({
    where: { status: "RUNNING", startedAt: { lt: new Date(now.getTime() - RUNNING_EXPIRES_MS) } },
    data: { status: "FAILED", finishedAt: now, error: "The backup did not finish within 12 hours. See backups/backup.log on the server." },
  });
  const copyStopped = await db.backupJob.updateMany({
    where: { offsiteStatus: "RUNNING", offsiteStartedAt: { lt: new Date(now.getTime() - RUNNING_EXPIRES_MS) } },
    data: { offsiteStatus: "FAILED", offsiteFinishedAt: now, offsiteError: "The off-site copy did not finish within 12 hours. See backups/backup.log on the server." },
  });
  await db.backupJob.updateMany({
    where: { copyStatus: "RUNNING", finishedAt: { lt: new Date(now.getTime() - RUNNING_EXPIRES_MS) } },
    data: { copyStatus: "FAILED", copyFinishedAt: now, copyError: "The copy to the shared folder did not finish within 12 hours. See backups/backup.log on the server." },
  });
  const s = await getSetting("backups");
  const slot = latestSlot(s, now, appTimeZone());
  let queued = false;
  if (slot && !(await db.backupJob.findUnique({ where: { slotAt: slot }, select: { id: true } }))) {
    try {
      await db.backupJob.create({ data: { trigger: "schedule", slotAt: slot, requestedAt: now, folder: s.folder, keepDays: Math.max(s.keepDays, minKeepDays()), ...offsiteOf(s) } });
      queued = true;
    } catch (e) {
      // Another worker queued the same time meanwhile.
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
  }
  return { queued, expired: expired.count, stopped: stopped.count, copiesStopped: copyStopped.count };
}

/** When the server's backup timer last checked in, or null when it never has. */
export async function backupTimerSeen(): Promise<Date | null> {
  const at = (await getSetting("backupTimer")).lastSeenAt;
  const t = at ? Date.parse(at) : Number.NaN;
  return Number.isNaN(t) ? null : new Date(t);
}

export function timerState(seen: Date | null, now = new Date()): "never" | "late" | "ok" {
  if (!seen) return "never";
  return now.getTime() - seen.getTime() > TIMER_LATE_MS ? "late" : "ok";
}

/** The newest jobs, with who asked for each. */
export function recentBackupJobs(take = 20) {
  return db.backupJob.findMany({ orderBy: { id: "desc" }, take, include: { requestedBy: { select: { name: true } } } });
}

/** Phase 413: whether the newest recorded backup is encrypted; null when none is recorded yet. */
export async function newestBackupEncrypted(): Promise<boolean | null> {
  const run = await db.backupRun.findFirst({ orderBy: { at: "desc" }, select: { encrypted: true } });
  return run ? run.encrypted : null;
}
