// Phase 366: backups on a schedule an administrator sets in Setup > Backups, into a folder they
// choose among those the server's owner allows. The app only plans: the worker queues a backup
// job when a scheduled time passes, and the server's backup timer (scripts/backup.sh --queue,
// from the host's cron every five minutes) takes the job, makes the backup and records it. The
// app cannot run the backup itself: the database dump and the attachment archive are made on the
// host, which the web and worker containers have no access to (and should not have).
import path from "node:path";
import { DateTime } from "luxon";

export type BackupSchedule = {
  enabled: boolean;
  frequency: "daily" | "weekly";
  /** 0 = Sunday ... 6 = Saturday; used when weekly. */
  weekdays: number[];
  /** "HH:MM" in the desk's time zone. */
  time: string;
  /** Scheduled times before this one never count (the schedule was switched on or changed then). */
  since?: string;
};

/** SEC-37: the fewest days backups are kept, unless the server's owner says otherwise. */
export const DEFAULT_MIN_KEEP_DAYS = 7;
export const validMinKeepDays = (raw: string) => /^\d{1,4}$/.test(raw.trim()) && Number(raw) >= 1 && Number(raw) <= 3650;

/**
 * The fewest days an administrator may keep backups: BACKUP_MIN_KEEP_DAYS, the owner's to set. Someone
 * with Setup rights could otherwise have all but the two newest deleted. The server's script applies
 * the same limit where it deletes (scripts/backup.sh), whatever the database says.
 */
export function minKeepDays(env: Record<string, string | undefined> = process.env): number {
  const raw = env.BACKUP_MIN_KEEP_DAYS;
  return raw && validMinKeepDays(raw) ? Number(raw) : DEFAULT_MIN_KEEP_DAYS;
}

export const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Luxon numbers weekdays 1 = Monday ... 7 = Sunday; ours follow WEEKDAYS (0 = Sunday). */
const toLuxon = (d: number) => (d === 0 ? 7 : d);

function days(s: BackupSchedule) {
  return s.frequency === "daily" ? [0, 1, 2, 3, 4, 5, 6] : [...new Set(s.weekdays)].filter((d) => d >= 0 && d <= 6);
}

function at(day: DateTime, time: string) {
  const [h, m] = time.split(":").map(Number);
  // Luxon moves a time that a clock change skips forward, so a 02:30 on a spring-forward day still happens.
  return day.set({ hour: h, minute: m, second: 0, millisecond: 0 });
}

/**
 * The most recent scheduled time at or before `now`, or null: switched off, no day chosen, an
 * unreadable time, or none since the schedule was switched on or changed.
 */
export function latestSlot(s: BackupSchedule, now: Date, zone: string): Date | null {
  if (!s.enabled || !TIME_PATTERN.test(s.time)) return null;
  const chosen = days(s);
  if (!chosen.length) return null;
  const local = DateTime.fromJSDate(now, { zone });
  for (let back = 0; back <= 7; back++) {
    const day = local.minus({ days: back });
    if (!chosen.some((d) => toLuxon(d) === day.weekday)) continue;
    const slot = at(day, s.time);
    if (slot.toMillis() > now.getTime()) continue;
    const since = s.since ? Date.parse(s.since) : Number.NaN;
    if (!Number.isNaN(since) && slot.toMillis() < since) return null;
    return slot.toJSDate();
  }
  return null;
}

/** The next scheduled time after `now`, or null when backups do not run on a schedule. */
export function nextSlot(s: BackupSchedule, now: Date, zone: string): Date | null {
  if (!s.enabled || !TIME_PATTERN.test(s.time)) return null;
  const chosen = days(s);
  if (!chosen.length) return null;
  const local = DateTime.fromJSDate(now, { zone });
  for (let ahead = 0; ahead <= 7; ahead++) {
    const day = local.plus({ days: ahead });
    if (!chosen.some((d) => toLuxon(d) === day.weekday)) continue;
    const slot = at(day, s.time);
    if (slot.toMillis() > now.getTime()) return slot.toJSDate();
  }
  return null;
}

/**
 * The longest stretch, in days, between two scheduled backups: 1 every day, 7 once a week, 4 for
 * Monday and Friday (Monday to Friday). System status allows one day more before it calls the
 * newest backup too old. Null when backups do not run on a schedule.
 */
export function longestGapDays(s: BackupSchedule): number | null {
  if (!s.enabled) return null;
  const chosen = days(s).sort((a, b) => a - b);
  if (!chosen.length) return null;
  if (chosen.length === 1) return 7;
  let longest = 0;
  for (let i = 0; i < chosen.length; i++) {
    const next = i + 1 < chosen.length ? chosen[i + 1] : chosen[0] + 7;
    longest = Math.max(longest, next - chosen[i]);
  }
  return longest;
}

/** Folders as the server's backup timer reads them: absolute, plain characters, no "." or ".." parts. */
const FOLDER_PATTERN = /^\/[A-Za-z0-9._\/-]*$/;

function plainFolder(p: string) {
  if (!FOLDER_PATTERN.test(p)) return null;
  if (p.split("/").some((part) => part === "." || part === "..")) return null;
  const trimmed = p.length > 1 ? p.replace(/\/+$/, "") : p;
  return path.posix.normalize(trimmed);
}

/**
 * The folders the server's owner allows backups in (BACKUP_FOLDERS in .env.deploy, separated by
 * ":"), each absolute. An unusable entry is left out. None: only the installation's own backups
 * folder can be used.
 */
export function allowedBackupRoots(env: string | undefined = process.env.BACKUP_FOLDERS): string[] {
  const roots = (env ?? "")
    .split(":")
    .map((r) => r.trim())
    .filter(Boolean)
    .map(plainFolder)
    .filter((r): r is string => !!r && r !== "/");
  return [...new Set(roots)];
}

/** Places that must never hold a backup, whatever BACKUP_FOLDERS says: shared, temporary or system folders. */
const FORBIDDEN = ["/tmp", "/var/tmp", "/dev", "/proc", "/sys", "/run", "/etc", "/boot", "/bin", "/sbin", "/usr", "/lib", "/lib64"];

/**
 * Why a backup folder cannot be used, or null when it can. "" is the installation's own backups
 * folder and always allowed. Anything else must be inside a folder the server's owner allows.
 */
export function backupFolderError(folder: string, roots: string[]): string | null {
  const raw = folder.trim();
  if (raw === "") return null;
  if (raw.length > 200) return "Use a shorter folder path (200 characters at most).";
  if (!raw.startsWith("/")) return "Give the full path of the folder on the server, starting with /.";
  const clean = plainFolder(raw);
  if (!clean) return "Use letters, digits, dots, dashes, underscores and / only, and no . or .. parts.";
  if (FORBIDDEN.some((f) => clean === f || clean.startsWith(`${f}/`))) return "Choose a folder for data: temporary and system folders cannot hold backups.";
  if (!roots.length) return "The server allows backups only in the installation's own backups folder. Its owner can allow more folders (BACKUP_FOLDERS in .env.deploy).";
  if (!roots.some((r) => clean === r || clean.startsWith(`${r}/`))) return `Choose a folder inside one the server allows: ${roots.join(", ")}.`;
  return null;
}

/** The folder as stored: trimmed and normalised, "" for the installation's own. */
export function normaliseBackupFolder(folder: string) {
  const raw = folder.trim();
  return raw === "" ? "" : (plainFolder(raw) ?? raw);
}

// Phase 382: off-site copies to Azure storage --------------------------------------------------

/** An Azure storage account name: 3 to 24 lowercase letters and digits. */
export const OFFSITE_ACCOUNT_PATTERN = /^[a-z0-9]{3,24}$/;
/** An Azure blob container name: 3 to 63 lowercase letters, digits and single hyphens, a letter or digit at each end. */
export const OFFSITE_CONTAINER_PATTERN = /^(?!.*--)[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;

/**
 * The storage accounts the server's owner allows backups to be copied to (BACKUP_OFFSITE_ACCOUNTS
 * in .env.deploy, separated by ":"). Names that are not account names are left out.
 */
export function allowedOffsiteAccounts(env: string | undefined = process.env.BACKUP_OFFSITE_ACCOUNTS): string[] {
  const names = (env ?? "")
    .split(":")
    .map((a) => a.trim())
    .filter((a) => OFFSITE_ACCOUNT_PATTERN.test(a));
  return [...new Set(names)];
}

/** Why an off-site destination cannot be used, per field, or {} when it can. */
export function offsiteErrors(account: string, container: string, allowed: string[]): { offsiteAccount?: string; offsiteContainer?: string } {
  const errors: { offsiteAccount?: string; offsiteContainer?: string } = {};
  if (!allowed.length) errors.offsiteAccount = "The server allows no off-site copy yet. Its owner lists the storage accounts that may be used in BACKUP_OFFSITE_ACCOUNTS (.env.deploy).";
  else if (!OFFSITE_ACCOUNT_PATTERN.test(account)) errors.offsiteAccount = "Give the storage account's name: 3 to 24 lowercase letters and digits.";
  else if (!allowed.includes(account)) errors.offsiteAccount = `Choose a storage account the server allows: ${allowed.join(", ")}.`;
  if (!OFFSITE_CONTAINER_PATTERN.test(container)) errors.offsiteContainer = "Give the container's name: 3 to 63 lowercase letters, digits and single hyphens, starting and ending with a letter or digit.";
  return errors;
}
