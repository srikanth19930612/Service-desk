// Phase 166: the facts behind each check, read from the database, the settings and the disk.
import { readdir, readFile, statfs } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";
import { incomingConfig, outgoingConfig } from "@/lib/mail/config";
import { logOnlyRefused, NO_SERVER } from "@/lib/mail/deliver";
import { getSetting } from "@/lib/settings";
import { storageRoot } from "@/lib/storage";
import { JOB_LABELS } from "@/lib/system-log";
import { certificateFacts } from "./certificate";
import { channelFacts } from "./channel";
import { errorFacts } from "./errors";
import {
  accessReviewCheck,
  archiveCheck,
  backupCheck,
  backupCopyCheck,
  backupEncryptionCheck,
  certificateCheck,
  channelCheck,
  datesCheck,
  diskCheck,
  entraSyncCheck,
  errorsCheck,
  incomingMailCheck,
  jobsCheck,
  LIMITS,
  outgoingMailCheck,
  usedPercent,
  workerCheck,
  type CheckResult,
  malwareScanCheck,
  vaultKeyCheck,
} from "./checks";
import { lastWorkerBeat } from "./heartbeat";
import { REVIEW_EVERY_DAYS } from "@/lib/access/review";
import { lastReview } from "@/lib/access/review-data";
import { scannerFacts } from "@/lib/scan/service";
import { sealFailed, vaultKeyState } from "@/lib/vault/key-state";
import { longestGapDays, type BackupSchedule } from "@/lib/backups/schedule";
import { backupTimerSeen } from "@/lib/backups/service";

/** Phase 366: backups on a schedule may be the longest gap between two scheduled times, plus a day, old. */
function backupSchedule(s: BackupSchedule, timerSeen: Date | null) {
  const gap = longestGapDays(s);
  return gap === null ? null : { maxDays: gap + 1, timerSeen };
}

/** The migration that started recording backups: backups count as overdue only after its grace period. */
export const MONITORING_MIGRATION = "20261208070000_phase166_monitoring";
const MAILBOX_JOB = "mail.poll-and-process";
const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

async function outgoingFacts(now: Date) {
  const minutesAgo = new Date(now.getTime() - LIMITS.mailWaitMinutes * 60_000);
  const [failedRecently, waiting, blocked] = await Promise.all([
    // A mail given up on keeps its last retry time (plus the back-off) in sendAfter.
    db.emailMessage.count({ where: { direction: "OUTBOUND", status: "FAILED", sendAfter: { gte: new Date(now.getTime() - LIMITS.mailFailedHours * 3_600_000) } } }),
    // Mail due for a while and never tried, or still being retried since it was queued. Mail set
    // to go later is not waiting yet.
    db.emailMessage.findFirst({
      where: {
        direction: "OUTBOUND",
        status: { in: ["QUEUED", "SENDING"] },
        OR: [{ attempts: 0, sendAfter: { lte: minutesAgo } }, { attempts: { gt: 0 }, createdAt: { lte: minutesAgo } }],
      },
      orderBy: { createdAt: "asc" },
      select: { createdAt: true, sendAfter: true, attempts: true, lastError: true },
    }),
    outgoingConfig().then(
      (c) => (!c && logOnlyRefused() ? NO_SERVER : null),
      (err) => `Outgoing server settings cannot be used: ${message(err)}`,
    ),
  ]);
  return {
    failedRecently,
    oldestWaiting: waiting ? { since: waiting.attempts > 0 ? waiting.createdAt : waiting.sendAfter, lastError: waiting.lastError } : null,
    blocked,
  };
}

async function incomingFacts() {
  const [config, job] = await Promise.all([
    incomingConfig().then(
      (c) => ({ config: c ? ("set" as const) : ("none" as const), unusableReason: null }),
      (err) => ({ config: "unusable" as const, unusableReason: `Incoming server settings cannot be used: ${message(err)}` }),
    ),
    db.jobStatus.findUnique({ where: { name: MAILBOX_JOB } }),
  ]);
  return { ...config, failures: job?.failures ?? 0, lastError: job?.lastError ?? null };
}

async function diskFacts() {
  try {
    return { usedPercent: usedPercent(await statfs(storageRoot())) };
  } catch (err) {
    return { usedPercent: null, error: message(err) };
  }
}

/** When this database started recording backups (the Phase 166 migration). */
async function backupsWatchedSince(): Promise<Date | null> {
  try {
    const rows = await db.$queryRaw<{ finished_at: Date | null }[]>`SELECT finished_at FROM _prisma_migrations WHERE migration_name = ${MONITORING_MIGRATION} AND rolled_back_at IS NULL LIMIT 1`;
    return rows[0]?.finished_at ?? null;
  } catch {
    return null;
  }
}

/** Jobs whose failures the mailbox and sync checks already tell. */
const OWN_CHECK = [MAILBOX_JOB, "users.entra-sync"];

async function jobFacts() {
  const failing = await db.jobStatus.findMany({ where: { failures: { gt: 0 }, name: { notIn: OWN_CHECK } }, orderBy: { failures: "desc" } });
  return failing.map((j) => ({ label: JOB_LABELS[j.name]?.label ?? j.name, failures: j.failures, lastOkAt: j.lastOkAt, lastError: j.lastError }));
}

/** Phase 396: the newest backup the timer finished, and whether it left the server. */
async function copyFacts(offsite: boolean, env: Record<string, string | undefined>) {
  const configured = offsite || Boolean(env.BACKUP_COPY_DIR?.trim());
  const job = configured
    ? await db.backupJob.findFirst({ where: { status: "DONE" }, orderBy: { id: "desc" }, select: { offsiteStatus: true, offsiteError: true, copyStatus: true, copyError: true } })
    : null;
  const why = (error: string | null) => error || "See backups/backup.log on the server.";
  const failed = job?.offsiteStatus === "FAILED" ? why(job.offsiteError) : job?.copyStatus === "FAILED" ? why(job.copyError) : null;
  return { production: env.NODE_ENV === "production", configured, newest: job ? { failed, done: job.offsiteStatus === "DONE" || job.copyStatus === "DONE" } : null };
}

/** Phase 396: the database's own count of what it archived and could not. */
async function archiveFacts() {
  const [row] = await db.$queryRaw<{ mode: string; failing: boolean; last: number | null }[]>`
    SELECT current_setting('archive_mode') AS mode,
      coalesce(last_failed_time > coalesce(last_archived_time, '-infinity'), false) AS failing,
      extract(epoch FROM last_archived_time)::float8 AS last
    FROM pg_stat_archiver`;
  return { on: row?.mode !== undefined && row.mode !== "off", failing: row?.failing ?? false, lastAt: row?.last ? new Date(row.last * 1000) : null };
}

/** Every check, in the order the status page lists them. */
export async function gatherChecks(now = new Date(), env: Record<string, string | undefined> = process.env): Promise<CheckResult[]> {
  const [beat, outgoing, incoming, entraSettings, entraState, newest, watchedSince, disk, backupSettings, timerSeen, jobs, errors, certificate, dates, channel] = await Promise.all([
    lastWorkerBeat(),
    outgoingFacts(now),
    incomingFacts(),
    getSetting("entraSync"),
    getSetting("entraSyncState"),
    db.backupRun.findFirst({ orderBy: { at: "desc" }, select: { at: true, encrypted: true } }),
    backupsWatchedSince(),
    diskFacts(),
    getSetting("backups"),
    backupTimerSeen(),
    jobFacts(),
    errorFacts(now),
    certificateFacts(env.APP_URL, now),
    getSetting("watchDates"),
    channelFacts(now),
  ]);
  const [copy, archive, review, vault, scanner] = await Promise.all([copyFacts(backupSettings.offsite, env), archiveFacts(), lastReview(), vaultKeyState(), scannerFacts()]);
  return [
    workerCheck(beat, now),
    jobsCheck(jobs, now),
    errorsCheck(errors),
    outgoingMailCheck(outgoing, now),
    incomingMailCheck(incoming),
    entraSyncCheck({ daily: entraSettings.daily, at: entraState.at ? new Date(entraState.at) : null, ok: entraState.ok, error: entraState.error }, now),
    backupCheck({ newest: newest?.at ?? null, production: env.NODE_ENV === "production", watchedSince, schedule: backupSchedule(backupSettings, timerSeen) }, now),
    backupCopyCheck(copy),
    backupEncryptionCheck({ production: env.NODE_ENV === "production", newest: newest ? { encrypted: newest.encrypted } : null }),
    archiveCheck(archive, now),
    diskCheck(disk),
    certificateCheck(certificate, now),
    datesCheck(dates.items, now),
    channelCheck(channel),
    accessReviewCheck({ production: env.NODE_ENV === "production", last: review ? { at: review.createdAt, by: review.reviewerName } : null, everyDays: REVIEW_EVERY_DAYS }, now),
    malwareScanCheck({ enabled: scanner.enabled, whenDown: scanner.whenDown, version: scanner.scanner?.version ?? null, signatures: scanner.scanner?.signatures ?? null, error: scanner.error }, now),
    vaultKeyCheck({ on: vault !== null, previousHeld: Boolean(vault?.previousId), waiting: vault?.previous ?? 0, unverified: vault?.older ?? 0, unreadable: vault?.unreadable ?? 0, sealFailed: vault ? sealFailed(vault) : 0 }),
  ];
}

// The status page's other facts ---------------------------------------------------------------

/** The version: the build's APP_VERSION (a git description), else package.json's. */
export async function appVersion(env: Record<string, string | undefined> = process.env): Promise<string> {
  if (env.APP_VERSION?.trim()) return env.APP_VERSION.trim().slice(0, 80);
  try {
    return (JSON.parse(await readFile(path.join(process.cwd(), "package.json"), "utf8")) as { version?: string }).version ?? "unknown";
  } catch {
    return "unknown";
  }
}

export type MigrationFacts = { applied: number; latest: string | null; pending: string[]; failed: string[] };

/** Migrations in the image against those the database finished: pending ones and failed ones. */
export async function migrationFacts(): Promise<MigrationFacts> {
  const rows = await db.$queryRaw<{ migration_name: string; finished_at: Date | null; rolled_back_at: Date | null }[]>`SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations`;
  const done = new Set(rows.filter((r) => r.finished_at && !r.rolled_back_at).map((r) => r.migration_name));
  const failed = rows.filter((r) => !r.finished_at && !r.rolled_back_at).map((r) => r.migration_name);
  let shipped: string[] = [];
  try {
    const entries = await readdir(path.join(process.cwd(), "prisma", "migrations"), { withFileTypes: true });
    shipped = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  } catch {
    // No migrations folder beside the app: pending ones cannot be listed.
  }
  const applied = [...done].sort();
  return { applied: done.size, latest: applied.at(-1) ?? null, pending: shipped.filter((n) => !done.has(n) && !failed.includes(n)), failed };
}
