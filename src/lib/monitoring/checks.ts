// Phase 166: the checks behind Setup > System status and the alerts to administrators. Pure rules
// over facts gathered elsewhere (gather.ts), so each threshold can be tested on its own.

export type CheckState = "ok" | "problem" | "off" | "unknown";

/** How administrators hear about a problem: the bell and a mail, the bell alone, or not at all. */
export type AlertChannel = "bell+mail" | "bell" | "none";

export type CheckResult = {
  key: string;
  label: string;
  state: CheckState;
  detail: string;
  alert: AlertChannel;
};

export const LIMITS = {
  /** The worker counts as late when no scheduled job has started for this long. */
  workerLateMinutes: 10,
  /** Mail waiting longer than this (not yet sent, not given up) is a problem. */
  mailWaitMinutes: 30,
  /** Mail given up on after every retry stays a problem this long. */
  mailFailedHours: 24,
  /** Failed mailbox reads in a row (one a minute) before it is a problem. */
  mailboxFailures: 3,
  /** A nightly Entra sync that has not run for this long is a problem. */
  entraStaleHours: 48,
  /** The newest backup may be this old. */
  backupMaxDays: 2,
  /** Phase 366: the server's backup timer checks in every five minutes; quiet for longer than this, it has stopped. */
  backupTimerLateMinutes: 15,
  /** Storage disk use, in percent, from which it is a problem. */
  diskPercent: 85,
} as const;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "3 minutes", "5 hours", "2 days": how long ago, roughly. */
export function ago(from: Date, now: Date): string {
  const ms = Math.max(0, now.getTime() - from.getTime());
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (ms < HOUR) return unit(Math.floor(ms / MINUTE), "minute");
  if (ms < 2 * DAY) return unit(Math.floor(ms / HOUR), "hour");
  return unit(Math.floor(ms / DAY), "day");
}

export type WorkerState = "ok" | "late" | "unknown";

/** The worker's state from the newest job start: unknown before any job ever ran. */
export function workerState(lastStartedAt: Date | null, now: Date): WorkerState {
  if (!lastStartedAt) return "unknown";
  return now.getTime() - lastStartedAt.getTime() > LIMITS.workerLateMinutes * MINUTE ? "late" : "ok";
}

/**
 * /api/health's answer. The container's own health check reads only the status code, so a late
 * worker leaves it at 200; an outside monitor asks with ?worker=required and then gets 503.
 * Nothing else (backups, disk, errors) is told to the public.
 */
export function healthReply(databaseOk: boolean, worker: WorkerState, workerRequired: boolean): { status: number; body: { status: string; worker?: WorkerState } } {
  if (!databaseOk) return { status: 503, body: { status: "error" } };
  if (workerRequired && worker !== "ok") return { status: 503, body: { status: "degraded", worker } };
  return { status: 200, body: { status: "ok", worker } };
}

/** The worker itself. It cannot warn about its own absence, so this one only shows on the page and in /api/health. */
export function workerCheck(lastStartedAt: Date | null, now: Date): CheckResult {
  const base = { key: "worker", label: "Background worker", alert: "none" as const };
  const state = workerState(lastStartedAt, now);
  if (state === "unknown") return { ...base, state: "problem", detail: "No scheduled job has run yet: the worker has not started." };
  if (state === "late") return { ...base, state: "problem", detail: `No scheduled job has started for ${ago(lastStartedAt!, now)}: the worker is stopped or stuck.` };
  return { ...base, state: "ok", detail: `Last job started ${ago(lastStartedAt!, now)} ago.` };
}

export type OutgoingFacts = {
  /** Mail given up on after every retry within LIMITS.mailFailedHours. */
  failedRecently: number;
  /** The mail waiting longest to go: since it was due (first try) or queued (retries), with its last error. */
  oldestWaiting: { since: Date; lastError: string | null } | null;
  /** Why nothing is being sent, when the worker says so (no server, unusable settings). */
  blocked: string | null;
};

/** Outgoing mail. Its alert is the bell alone: a mail about mail that cannot be sent would wait in the same queue. */
export function outgoingMailCheck(f: OutgoingFacts, now: Date): CheckResult {
  const base = { key: "outgoingMail", label: "Outgoing mail", alert: "bell" as const };
  const waited = f.oldestWaiting ? now.getTime() - f.oldestWaiting.since.getTime() : 0;
  if (f.oldestWaiting && waited > LIMITS.mailWaitMinutes * MINUTE) {
    const why = f.blocked ?? f.oldestWaiting.lastError;
    return { ...base, state: "problem", detail: `Mail has waited ${ago(f.oldestWaiting.since, now)} to be sent.${why ? ` ${why}` : ""}` };
  }
  if (f.failedRecently > 0) {
    return {
      ...base,
      state: "problem",
      detail: `${f.failedRecently} ${f.failedRecently === 1 ? "mail" : "mails"} could not be sent after every retry in the last ${LIMITS.mailFailedHours} hours (Setup > System log has the causes).`,
    };
  }
  return { ...base, state: "ok", detail: f.oldestWaiting ? "Mail is going out." : "Nothing is waiting to be sent." };
}

export type IncomingFacts = {
  /** "none": no incoming server; "unusable": its saved settings cannot be read. */
  config: "set" | "none" | "unusable";
  unusableReason?: string | null;
  /** Failed mailbox reads in a row, and the last error (from the job's status). */
  failures: number;
  lastError: string | null;
};

export function incomingMailCheck(f: IncomingFacts): CheckResult {
  const base = { key: "incomingMail", label: "Incoming mailbox", alert: "bell+mail" as const };
  if (f.config === "none") return { ...base, state: "off", detail: "No incoming mail server is set." };
  if (f.config === "unusable") return { ...base, state: "problem", detail: f.unusableReason ?? "The incoming server settings cannot be used." };
  if (f.failures >= LIMITS.mailboxFailures) {
    return { ...base, state: "problem", detail: `The mailbox could not be read ${f.failures} times in a row.${f.lastError ? ` ${f.lastError}` : ""}` };
  }
  return { ...base, state: "ok", detail: "The mailbox is read every minute." };
}

export type EntraFacts = { daily: boolean; at: Date | null; ok: boolean; error: string | null };

export function entraSyncCheck(f: EntraFacts, now: Date): CheckResult {
  const base = { key: "entraSync", label: "User sync from Microsoft Entra ID", alert: "bell+mail" as const };
  if (!f.daily && !f.at) return { ...base, state: "off", detail: "The sync is not used." };
  if (f.at && !f.ok) return { ...base, state: "problem", detail: `The last sync, ${ago(f.at, now)} ago, failed.${f.error ? ` ${f.error}` : ""}` };
  if (f.daily && f.at && now.getTime() - f.at.getTime() > LIMITS.entraStaleHours * HOUR) {
    return { ...base, state: "problem", detail: `The nightly sync has not run for ${ago(f.at, now)}.` };
  }
  if (!f.at) return { ...base, state: "ok", detail: "The nightly sync has not run yet." };
  return { ...base, state: "ok", detail: `Last sync ${ago(f.at, now)} ago.` };
}

export type BackupFacts = {
  newest: Date | null;
  /** Production: backups are expected. Elsewhere they are watched only once one is recorded. */
  production: boolean;
  /** When backups started being recorded here (the Phase 166 migration): the grace period before "none yet" counts. */
  watchedSince: Date | null;
  /**
   * Phase 366: backups on the schedule set in Setup > Backups. The newest backup may then be as old
   * as the longest stretch between two scheduled times plus a day, and in production the server's
   * backup timer must be checking in. Null or absent: no schedule (backups run from the server's cron).
   */
  schedule?: { maxDays: number; timerSeen: Date | null } | null;
};

export function backupCheck(f: BackupFacts, now: Date): CheckResult {
  const base = { key: "backups", label: "Backups", alert: "bell+mail" as const };
  const maxDays = f.schedule ? f.schedule.maxDays : LIMITS.backupMaxDays;
  const limit = maxDays * DAY;
  if (f.schedule && f.production) {
    const seen = f.schedule.timerSeen;
    if (!seen) return { ...base, state: "problem", detail: "Backups are scheduled in Setup > Backups, but the server's backup timer has never checked in. Install it (docs/DEPLOYMENT.md, Backups)." };
    if (now.getTime() - seen.getTime() > LIMITS.backupTimerLateMinutes * MINUTE) {
      return { ...base, state: "problem", detail: `Backups are scheduled in Setup > Backups, but the server's backup timer last checked in ${ago(seen, now)} ago.` };
    }
  }
  const how = f.schedule ? "Check Setup > Backups." : "Schedule backups in Setup > Backups, or run scripts/backup.sh nightly (docs/DEPLOYMENT.md).";
  if (!f.newest) {
    if (!f.production) return { ...base, state: "off", detail: "No backup is recorded. Backups are watched in production, or once scripts/backup.sh records one." };
    const grace = !f.watchedSince || now.getTime() - f.watchedSince.getTime() <= limit;
    return grace
      ? { ...base, state: "ok", detail: `No backup is recorded yet. ${how}` }
      : { ...base, state: "problem", detail: `No backup has been recorded in ${maxDays} days. ${how}` };
  }
  if (now.getTime() - f.newest.getTime() > limit) return { ...base, state: "problem", detail: `The newest backup is ${ago(f.newest, now)} old. ${how}` };
  return { ...base, state: "ok", detail: `The newest backup is ${ago(f.newest, now)} old.` };
}

export type DiskFacts = { usedPercent: number | null; error?: string | null };

export function diskCheck(f: DiskFacts): CheckResult {
  const base = { key: "disk", label: "Attachment storage disk", alert: "bell+mail" as const };
  if (f.usedPercent === null) return { ...base, state: "unknown", detail: f.error ? `Disk use cannot be read: ${f.error}` : "Disk use cannot be read." };
  const used = Math.round(f.usedPercent);
  if (f.usedPercent >= LIMITS.diskPercent) return { ...base, state: "problem", detail: `The disk is ${used}% full.` };
  return { ...base, state: "ok", detail: `The disk is ${used}% full.` };
}

/** "820 KB", "1.4 GB": a size for people. */
export function byteSize(bytes: number | bigint | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  let n = Number(bytes);
  const units = ["bytes", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return i === 0 ? `${n} bytes` : `${n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

/** Used share of a file system from statfs numbers, in percent; null when they make no sense. */
export function usedPercent(s: { blocks: number | bigint; bavail: number | bigint }): number | null {
  const blocks = Number(s.blocks);
  const avail = Number(s.bavail);
  if (!Number.isFinite(blocks) || blocks <= 0 || !Number.isFinite(avail)) return null;
  return Math.min(100, Math.max(0, (1 - avail / blocks) * 100));
}
