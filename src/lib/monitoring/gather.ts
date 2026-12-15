// Phase 166: the facts behind each check, read from the database, the settings and the disk.
import { readdir, readFile, statfs } from "node:fs/promises";
import path from "node:path";
import { db } from "@/lib/db";
import { incomingConfig, outgoingConfig } from "@/lib/mail/config";
import { logOnlyRefused, NO_SERVER } from "@/lib/mail/deliver";
import { getSetting } from "@/lib/settings";
import { storageRoot } from "@/lib/storage";
import {
  backupCheck,
  diskCheck,
  entraSyncCheck,
  incomingMailCheck,
  LIMITS,
  outgoingMailCheck,
  usedPercent,
  workerCheck,
  type CheckResult,
} from "./checks";
import { lastWorkerBeat } from "./heartbeat";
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

/** Every check, in the order the status page lists them. */
export async function gatherChecks(now = new Date(), env: Record<string, string | undefined> = process.env): Promise<CheckResult[]> {
  const [beat, outgoing, incoming, entraSettings, entraState, newest, watchedSince, disk, backupSettings, timerSeen] = await Promise.all([
    lastWorkerBeat(),
    outgoingFacts(now),
    incomingFacts(),
    getSetting("entraSync"),
    getSetting("entraSyncState"),
    db.backupRun.findFirst({ orderBy: { at: "desc" }, select: { at: true } }),
    backupsWatchedSince(),
    diskFacts(),
    getSetting("backups"),
    backupTimerSeen(),
  ]);
  return [
    workerCheck(beat, now),
    outgoingMailCheck(outgoing, now),
    incomingMailCheck(incoming),
    entraSyncCheck({ daily: entraSettings.daily, at: entraState.at ? new Date(entraState.at) : null, ok: entraState.ok, error: entraState.error }, now),
    backupCheck({ newest: newest?.at ?? null, production: env.NODE_ENV === "production", watchedSince, schedule: backupSchedule(backupSettings, timerSeen) }, now),
    diskCheck(disk),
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
