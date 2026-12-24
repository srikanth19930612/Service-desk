// Phase 166: the checks behind Setup > System status and the alerts to administrators. Pure rules
// over facts gathered elsewhere (gather.ts), so each threshold can be tested on its own.

/** Where the checks are shown. */
export const STATUS_PATH = "/admin/system-status";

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
  /** Phase 396: unexpected errors in an hour from which it is a problem; one never seen before always is. */
  errorsPerHour: 10,
  /** Phase 396: a scheduled job that failed this often in a row. */
  jobFailures: 3,
  /** Phase 396: ... or, however rarely it runs, failed last and has not succeeded for this long. */
  jobFailedHours: 24,
  /** Phase 396: the proxy renews the certificate about 30 days before its end. */
  certificateDays: 14,
  /** Phase 396: how long before a watched date people hear. */
  watchDays: 21,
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

// Phase 396 -----------------------------------------------------------------------------------

export type JobFacts = { label: string; failures: number; lastOkAt: Date | null; lastError: string | null };

/** The scheduled jobs that have no check of their own. */
export function jobsCheck(jobs: JobFacts[], now: Date): CheckResult {
  const base = { key: "jobs", label: "Scheduled jobs", alert: "bell+mail" as const };
  const long = (j: JobFacts) => !j.lastOkAt || now.getTime() - j.lastOkAt.getTime() > LIMITS.jobFailedHours * HOUR;
  const failing = jobs.filter((j) => j.failures >= LIMITS.jobFailures || (j.failures > 0 && long(j)));
  if (!failing.length) return { ...base, state: "ok", detail: "No job keeps failing." };
  const [first] = failing;
  const more = failing.length > 1 ? ` ${failing.length - 1} more ${failing.length === 2 ? "job is" : "jobs are"} failing.` : "";
  return { ...base, state: "problem", detail: `${first.label} failed ${first.failures} ${first.failures === 1 ? "time" : "times in a row"}.${first.lastError ? ` ${first.lastError.slice(0, 300)}` : ""}${more}` };
}

export type ErrorFacts = { fresh: number; total: number; newest: string | null };

/** Unexpected errors: one never seen before, or many in an hour. */
export function errorsCheck(f: ErrorFacts): CheckResult {
  const base = { key: "errors", label: "Errors in the desk", alert: "bell+mail" as const };
  if (!f.total) return { ...base, state: "ok", detail: "No unexpected error in the last hour." };
  const count = `${f.total} unexpected ${f.total === 1 ? "error" : "errors"} in the last hour`;
  if (!f.fresh && f.total < LIMITS.errorsPerHour) return { ...base, state: "ok", detail: `${count}, none of them new.` };
  return { ...base, state: "problem", detail: `${count}${f.fresh ? `, ${f.fresh} not seen before` : ""}. Newest: ${f.newest ?? "unknown"}` };
}

export function certificateCheck(f: { state: "none" } | { state: "read"; endsAt: Date } | { state: "failed"; error: string }, now: Date): CheckResult {
  const base = { key: "certificate", label: "Site certificate", alert: "bell+mail" as const };
  if (f.state === "none") return { ...base, state: "off", detail: "The desk is not served over https here." };
  if (f.state === "failed") return { ...base, state: "unknown", detail: `The certificate could not be read: ${f.error}` };
  const left = Math.floor((f.endsAt.getTime() - now.getTime()) / DAY);
  if (left < 0) return { ...base, state: "problem", detail: "The certificate has ended: browsers refuse the site." };
  if (left < LIMITS.certificateDays) return { ...base, state: "problem", detail: `The certificate ends in ${left} ${left === 1 ? "day" : "days"} and was not renewed. The proxy's log says why (docs/DEPLOYMENT.md, section 8).` };
  return { ...base, state: "ok", detail: `The certificate is good for ${left} more days.` };
}

/** Dates an administrator wants warned about ("YYYY-MM-DD"). */
export function datesCheck(items: { name: string; date: string }[], now: Date): CheckResult {
  const base = { key: "dates", label: "Dates to watch", alert: "bell+mail" as const };
  if (!items.length) return { ...base, state: "off", detail: "No date is set." };
  const left = items.map((i) => ({ name: i.name, days: Math.ceil((Date.parse(`${i.date}T00:00:00Z`) - now.getTime()) / DAY) })).sort((a, b) => a.days - b.days);
  const near = left.filter((i) => i.days <= LIMITS.watchDays);
  const days = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
  const say = (i: { name: string; days: number }) => (i.days < 0 ? `${i.name} ended ${days(-i.days)} ago` : i.days === 0 ? `${i.name} ends today` : `${i.name} ends in ${days(i.days)}`);
  if (near.length) return { ...base, state: "problem", detail: `${near.map(say).join("; ")}.` };
  return { ...base, state: "ok", detail: `${say(left[0])}.` };
}

export type CopyFacts = {
  production: boolean;
  /** A copy is set up: to Azure storage (Setup > Backups) or to a shared folder (BACKUP_COPY_DIR). */
  configured: boolean;
  /** The newest finished backup's copies; null: the timer has made no backup yet. */
  newest: { failed: string | null; done: boolean } | null;
};

/** Whether the backups leave the server. No copy at all shows here but alarms nobody: it is a decision to make, not an event. */
export function backupCopyCheck(f: CopyFacts): CheckResult {
  const base = { key: "backupCopy", label: "Backup copy off the server", alert: "bell+mail" as const };
  if (!f.configured) {
    if (!f.production) return { ...base, state: "off", detail: "No copy is set up." };
    return { ...base, alert: "none", state: "problem", detail: "Backups are only on this server: losing its disk loses them too. Set up a copy (docs/DEPLOYMENT.md, section 5)." };
  }
  if (f.newest?.failed) return { ...base, state: "problem", detail: `The newest backup was not copied. ${f.newest.failed}` };
  if (!f.newest?.done) return { ...base, state: "ok", detail: "The next scheduled backup will be copied." };
  return { ...base, state: "ok", detail: "The newest scheduled backup was copied." };
}

export type EncryptionFacts = { production: boolean; /** The newest recorded backup; null: none yet. */ newest: { encrypted: boolean } | null };

/**
 * Phase 413: whether the newest backup is encrypted. A plain one shows here but alarms nobody: like
 * the copy off the server it is a decision the server's owner makes, not an event.
 */
export function backupEncryptionCheck(f: EncryptionFacts): CheckResult {
  const base = { key: "backupEncryption", label: "Backup encryption", alert: "none" as const };
  if (!f.newest) return { ...base, state: "off", detail: "No backup is recorded yet." };
  if (f.newest.encrypted) return { ...base, state: "ok", detail: "The newest backup is encrypted. Keep a copy of its passphrase off the server: without it nobody can open the backups." };
  if (!f.production) return { ...base, state: "off", detail: "Backups are not encrypted." };
  return {
    ...base,
    state: "problem",
    detail: "Backups are not encrypted: whoever gets hold of a backup file can read everything in it. Name a passphrase file in BACKUP_PASSPHRASE_FILE on the server (docs/DEPLOYMENT.md, section 5).",
  };
}

export type AccessReviewFacts = { production: boolean; last: { at: Date; by: string } | null; everyDays: number };

/**
 * Phase 417: whether someone looked through who has access lately. Like the backup's encryption it
 * shows here and alarms nobody: it is a habit for the desk's owner, not an event.
 */
export function accessReviewCheck(f: AccessReviewFacts, now: Date): CheckResult {
  const base = { key: "accessReview", label: "Access review", alert: "none" as const };
  const where = "Setup > Access review lists every account with its rights and last sign-in.";
  if (!f.last) return f.production ? { ...base, state: "problem", detail: `Nobody has reviewed who has access yet. ${where}` } : { ...base, state: "off", detail: "No access review is recorded." };
  const days = Math.max(0, Math.floor((now.getTime() - f.last.at.getTime()) / 86_400_000));
  const when = days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
  if (days > f.everyDays) return { ...base, state: "problem", detail: `The last access review was ${when}, by ${f.last.by}: one is due every ${f.everyDays} days. ${where}` };
  return { ...base, state: "ok", detail: `Reviewed ${when} by ${f.last.by}. The next one is due in ${f.everyDays - days} ${f.everyDays - days === 1 ? "day" : "days"}.` };
}

/** Phase 432: what Setup > Malware scan is set to, and what the scanner said of itself just now. */
export type MalwareScanFacts = {
  enabled: boolean;
  whenDown: "refuse" | "accept";
  /** The scanner's own name and version; null when it did not answer. */
  version: string | null;
  /** When its signatures were made; null when it did not say. */
  signatures: Date | null;
  error: string | null;
};

/** Signatures come several times a day: a scanner whose newest are this old is not being updated. */
export const SIGNATURES_MAX_DAYS = 7;

/**
 * Phase 432: the malware scanner. A problem when scanning is on and the scanner does not answer
 * (files are then refused, or stored unscanned, as Setup says), and when its signatures have gone
 * old: a scanner that is not updated misses what is new.
 */
export function malwareScanCheck(f: MalwareScanFacts, now: Date): CheckResult {
  const base = { key: "malwareScan", label: "Malware scan", alert: "bell+mail" as const };
  if (!f.enabled) return { ...base, state: "off", detail: "Files sent to the desk are not scanned for malware. Setup > Malware scan switches it on once a scanner runs." };
  if (!f.version) {
    const meanwhile = f.whenDown === "refuse" ? "Until it does, files are refused and incoming mails that carry files wait in the mailbox." : "Until it does, files are stored without a scan.";
    return { ...base, state: "problem", detail: `The malware scanner does not answer. ${meanwhile} ${f.error ?? ""}`.trim() };
  }
  if (!f.signatures) return { ...base, state: "ok", detail: `${f.version} looks at every file before it is stored. It did not say how old its signatures are.` };
  const age = Math.max(0, Math.floor((now.getTime() - f.signatures.getTime()) / DAY));
  if (age > SIGNATURES_MAX_DAYS) {
    return { ...base, state: "problem", detail: `The malware scanner's signatures are ${age} days old: its updates have stopped, so it misses what is new. Look at the scanner's log on the server.` };
  }
  return { ...base, state: "ok", detail: `${f.version} looks at every file before it is stored. Its signatures are ${age === 0 ? "from today" : age === 1 ? "1 day old" : `${age} days old`}.` };
}

export type VaultKeyFacts = {
  on: boolean;
  previousHeld: boolean;
  /** Sealed with the previous key the server holds. */
  waiting: number;
  /** Kept before values named their key: whether a held key opens them is not known until they are sealed again. */
  unverified: number;
  /** Name a key the server does not hold. */
  unreadable: number;
  /** Values the last "seal again" could not open, while some are still to seal. */
  sealFailed: number;
};

/**
 * Phase 431: whether every kept password can be opened with a key this server holds. One that cannot (a restore
 * under another key, a key changed without the step in between) is told at once: until the missing key is back,
 * changing such a password in the desk replaces what nobody could read. A change of key under way is not a
 * problem; the row only says what the next step is. Values kept before a value named its key are "not known" until
 * they have been sealed again once: until then nothing shows that the key in use opens them, and the row does not say so.
 */
export function vaultKeyCheck(f: VaultKeyFacts): CheckResult {
  const base = { key: "vaultKey", label: "Password vault key", alert: "bell+mail" as const };
  const page = "Passwords > Vault key";
  if (!f.on) return { ...base, state: "off", detail: "The password vault is not switched on." };
  if (f.unreadable) {
    return { ...base, state: "problem", detail: `${f.unreadable} kept ${f.unreadable === 1 ? "value was" : "values were"} sealed with a key this server does not hold and cannot be opened. ${page} names the missing key.` };
  }
  const toSeal = f.waiting + f.unverified;
  if (f.sealFailed && toSeal) {
    return { ...base, state: "problem", detail: `Sealing again could not open ${f.sealFailed} kept ${f.sealFailed === 1 ? "value" : "values"}: the ${f.previousHeld ? "keys this server holds" : "key in use"} did not seal ${f.sealFailed === 1 ? "it" : "them"}. Put the key that did in VAULT_KEY_PREVIOUS and seal again (${page}).` };
  }
  if (f.previousHeld) {
    return toSeal
      ? { ...base, state: "ok", detail: `A change of key is under way: ${toSeal} kept ${toSeal === 1 ? "value still needs" : "values still need"} sealing again. ${page} does it.` }
      : { ...base, state: "ok", detail: "Nothing needs the previous key any more: finish the change of key on the server (scripts/vault-key.sh finish)." };
  }
  // Nothing says which key sealed these, so "every value opens" cannot be claimed until they have been sealed again.
  // Not known is not an alarm: a sealing that then fails to open them is (above).
  if (f.unverified) {
    return { ...base, state: "unknown", detail: `${f.unverified} kept ${f.unverified === 1 ? "value was" : "values were"} stored before values named their key, so the desk cannot tell whether the key in use opens ${f.unverified === 1 ? "it" : "them"}. ${page}: unlock and seal everything again (no password changes).` };
  }
  return { ...base, state: "ok", detail: "Every kept value opens with the key in use." };
}

export type ArchiveFacts = { on: boolean; failing: boolean; lastAt: Date | null };

/**
 * The database's archive for recovery to the minute. While it cannot be written the database keeps
 * every piece of its log, until the disk is full and it stops: so this is told early.
 */
export function archiveCheck(f: ArchiveFacts, now: Date): CheckResult {
  const base = { key: "archive", label: "Recovery to the minute", alert: "bell+mail" as const };
  if (!f.on) return { ...base, state: "off", detail: "Not switched on: a restore goes back to the newest backup (docs/DEPLOYMENT.md, section 5)." };
  if (f.failing) return { ...base, state: "problem", detail: `The database cannot write its archive${f.lastAt ? ` (last written ${ago(f.lastAt, now)} ago)` : ""}. Until it can, its log fills the disk: see the database's log on the server.` };
  return { ...base, state: "ok", detail: f.lastAt ? `Changes are archived; the last piece ${ago(f.lastAt, now)} ago.` : "Changes are archived; nothing has changed yet." };
}

/** The alert channel itself. Announced by the bell and mail, never to the channel. */
export function channelCheck(f: { on: boolean; stuck: number; lastError: string | null }): CheckResult {
  const base = { key: "alertChannel", label: "Alert channel", alert: "bell+mail" as const };
  if (!f.on) return { ...base, state: "off", detail: "No alert channel is switched on." };
  if (f.stuck) return { ...base, state: "problem", detail: `${f.stuck} ${f.stuck === 1 ? "alert" : "alerts"} could not be posted to the channel.${f.lastError ? ` ${f.lastError}` : ""}` };
  return { ...base, state: "ok", detail: "Alerts are posted to the channel." };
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
