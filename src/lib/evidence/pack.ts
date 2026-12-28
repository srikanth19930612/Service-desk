// Phase 433: the evidence pack. One ZIP an auditor can be handed: who can do what today, the
// reviews of that, the sign-ins and security events, the changes to access and settings, the
// backups and restore drills, and the desk's own checks, for a period. It is made when asked for
// and sent straight to the browser; the desk keeps no copy, only an audit entry with the pack's
// SHA-256, so a pack shown later can be told from one that was changed.
//
// What it must never hold: a password or its hash, a two-factor secret or recovery code, a session
// or reset token, an API key or its hash, anything from the password vault but counts, a server
// secret, or the values of settings (mail servers, Microsoft sign-in and the alert channel hold
// secrets). Every query here names its columns for that reason: nothing is read "whole".
import { createHash } from "node:crypto";
import { DateTime } from "luxon";
import { FLAG_LABELS, KEY_FLAG_LABELS, readSummary, REVIEW_EVERY_DAYS, signsInWith } from "@/lib/access/review";
import { accessKeys, accessRows } from "@/lib/access/review-data";
import { API_SCOPES, isScope } from "@/lib/api/keys";
import { audit } from "@/lib/audit";
import { ACCOUNT_LIMITS, CODE_LIMITS } from "@/lib/auth/throttle";
import { csvLine } from "@/lib/csv-out";
import { db } from "@/lib/db";
import { appVersion, gatherChecks, migrationFacts } from "@/lib/monitoring/gather";
import { retentionSettings } from "@/lib/retention";
import { getSetting } from "@/lib/settings";
import { appTimeZone } from "@/lib/time";
import { vaultKeyState } from "@/lib/vault/key-state";
import { FRESH_CODE_MINUTES, UNLOCK_HOURS } from "@/lib/vault/kinds";
import { REVEAL_LIMIT } from "@/lib/vault/service";
import { zip } from "@/lib/zip";

export const EVIDENCE_PATH = "/admin/evidence";
/** A log file in the pack holds this many rows at most; the list of files says when one was cut. */
export const EVIDENCE_ROW_LIMIT = 50_000;
/** The longest period one pack covers. */
export const EVIDENCE_MAX_DAYS = 400;
/** The two Setup rights a pack needs: it shows what the logs hold and who can do what. */
export const EVIDENCE_RIGHTS = ["admin.data", "admin.users"] as const;

/** The password rule in words, as lib/auth/password.ts enforces it (a test holds the two together). */
export const passwordRule = (min: number) => `at least ${min} characters, with a letter and a number`;

export class EvidenceError extends Error {}

export type EvidencePeriod = {
  /** The first moment in the period and the first after it. */
  from: Date;
  until: Date;
  /** The days as typed, in the desk's time zone: "2026-10-01". */
  fromDay: string;
  toDay: string;
};

/** The period two typed days stand for, in the desk's time zone. Throws EvidenceError in plain words. Pure. */
export function evidencePeriod(given: { from?: string | null; to?: string | null }, zone: string, now = new Date()): EvidencePeriod {
  const today = DateTime.fromJSDate(now, { zone }).startOf("day");
  const day = (v: string | null | undefined, otherwise: DateTime) => {
    if (!v) return otherwise;
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(v) ? DateTime.fromISO(v, { zone }).startOf("day") : null;
    if (!parsed?.isValid) throw new EvidenceError("Give the days as year-month-day, for example 2026-10-01.");
    return parsed;
  };
  const to = day(given.to, today);
  const from = day(given.from, to.minus({ days: 89 }));
  if (to < from) throw new EvidenceError("The period ends before it starts.");
  if (to > today) throw new EvidenceError("The period cannot end after today.");
  if (to.diff(from, "days").days + 1 > EVIDENCE_MAX_DAYS) throw new EvidenceError(`A pack covers at most ${EVIDENCE_MAX_DAYS} days. Make one for each part of a longer period.`);
  // The start of the next day, also where the clocks change at midnight.
  return { from: from.toJSDate(), until: to.plus({ days: 1 }).startOf("day").toJSDate(), fromDay: from.toISODate()!, toDay: to.toISODate()! };
}

type Cell = string | number | boolean | Date | null | undefined;
type Table = { name: string; shows: string; headers: string[]; rows: Cell[][]; cut?: boolean };

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : "");
const yesNo = (v: boolean) => (v ? "Yes" : "No");
const text = (t: Table) => `\uFEFF${[csvLine(t.headers), ...t.rows.map((r) => csvLine(r))].join("\r\n")}\r\n`;

/** An error text as the pack shows it: no mail address, nothing after a "?" in a web address, not long. Pure. */
export function shownError(text: string | null | undefined): string {
  return (text ?? "")
    .replace(/[^\s<>"'(),;:]+@[^\s<>"'(),;:]+/g, "(address)")
    .replace(/\?[^\s"']+/g, "?…")
    .slice(0, 500);
}

// What a saved account says about access. The rest of the form (phone, cost, description, …) is
// personal and no evidence of who can do what: the pack names those fields and leaves their values out.
const ACCOUNT_ACCESS = ["roles", "userType", "isActive", "loginEnabled", "raisesChanges", "groupIds", "requestViewScope", "profilePicture", "markedAvailable"];

/**
 * The details of an audit entry as the pack shows them. For a setting only the names of what was
 * saved: values can be secrets. For a saved account what it says about access, with roles by name
 * where `roleNames` knows them, and the names of the other fields. Pure.
 */
export function auditDetails(entityType: string, changes: unknown, action = "", roleNames?: Map<string, string>): string {
  if (changes === null || changes === undefined) return "";
  const fields = changes && typeof changes === "object" && !Array.isArray(changes) ? (changes as Record<string, unknown>) : null;
  if (entityType === "Setting" || entityType.startsWith("Setting.")) return fields ? `Saved: ${Object.keys(fields).sort().join(", ")}` : "Saved";
  if (entityType === "User" && (action === "create" || action === "update") && fields) {
    // In a fixed order: the database hands the fields back in an order of its own.
    const access = Object.fromEntries(
      ACCOUNT_ACCESS.filter((k) => k in fields).map((k) => {
        const v = fields[k];
        return [k, k === "roles" && Array.isArray(v) ? v.map((id) => roleNames?.get(String(id)) ?? id) : v];
      }),
    );
    const rest = Object.keys(fields)
      .filter((k) => !ACCOUNT_ACCESS.includes(k))
      .sort();
    return [Object.keys(access).length ? JSON.stringify(access) : "", rest.length ? `Also saved: ${rest.join(", ")}` : ""].filter(Boolean).join(". ").slice(0, 2000);
  }
  return JSON.stringify(changes).slice(0, 2000);
}

// Sign-ins and everything about proving who someone is.
const SIGN_IN = { OR: [{ action: { startsWith: "login" } }, { action: { startsWith: "password." } }, { action: { startsWith: "two_factor." } }, { action: { startsWith: "user.entra_" } }, { action: { in: ["vault.unlocked", "vault.limit_reached"] } }] };
// Changes to who can do what, to settings, and what left or was kept out of the desk. Of accounts:
// every entry that is not in the sign-in file, so the two files together hold all of them.
const CHANGES = {
  OR: [
    { entityType: { startsWith: "Setting" } },
    { entityType: { in: ["Role", "ApiKey", "AccessReview", "Vault", "Upload", "DataExport", "EvidencePack"] } },
    { entityType: "User", NOT: SIGN_IN },
    { action: "vault.rights_added" },
  ],
};

async function auditTable(name: string, shows: string, where: object, period: EvidencePeriod): Promise<Table> {
  const rows = await db.auditLog.findMany({
    where: { AND: [{ createdAt: { gte: period.from, lt: period.until } }, where] },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: EVIDENCE_ROW_LIMIT + 1,
    select: { createdAt: true, actorType: true, action: true, entityType: true, entityId: true, changes: true, ipAddress: true, actor: { select: { name: true, email: true } } },
  });
  const cut = rows.length > EVIDENCE_ROW_LIMIT;
  const roleNames = new Map((await db.role.findMany({ select: { id: true, name: true } })).map((r) => [r.id, r.name]));
  return {
    name,
    shows,
    cut,
    headers: ["When (UTC)", "Who", "Email", "What", "Record type", "Record id", "From address", "Details"],
    rows: rows.slice(0, EVIDENCE_ROW_LIMIT).map((r) => [iso(r.createdAt), r.actorType === "system" ? "System" : (r.actor?.name ?? ""), r.actor?.email ?? "", r.action, r.entityType, r.entityId ?? "", r.ipAddress ?? "", auditDetails(r.entityType, r.changes, r.action, roleNames)]),
  };
}

async function tables(period: EvidencePeriod, now: Date): Promise<Table[]> {
  const inPeriod = { gte: period.from, lt: period.until };
  const [version, migrations, checks, signIn, twoFactor, retention, backups, scan, channel, privacy, vault, accounts, keys] = await Promise.all([
    appVersion(),
    migrationFacts(),
    gatherChecks(now),
    getSetting("signInRules"),
    getSetting("twoFactor"),
    retentionSettings(),
    getSetting("backups"),
    getSetting("malwareScan"),
    getSetting("alertChannel"),
    getSetting("privacyNotice"),
    vaultKeyState(),
    accessRows(now),
    accessKeys(now),
  ]);
  const [people, technicians, keepers, sessions] = await Promise.all([
    db.user.count({ where: { isActive: true } }),
    db.user.count({ where: { isActive: true, userType: "TECHNICIAN" } }),
    // By a role, or by access of their own (Phase 512).
    db.user.count({ where: { isActive: true, OR: [{ roles: { some: { role: { permissions: { some: { module: "passwords" } } } } } }, { userType: "TECHNICIAN", passwordAccess: { isNot: null } }] } }),
    db.session.count({ where: { expiresAt: { gt: now } } }),
  ]);

  const system: Table = {
    name: "01-system.csv",
    shows: "The desk as it is set up today: its version, the rules for signing in, what is switched on.",
    headers: ["Area", "Fact", "Value"],
    rows: [
      ["Desk", "Version", version],
      ["Desk", "Database changes applied", migrations.applied],
      ["Desk", "Newest database change", migrations.latest ?? ""],
      ["Desk", "Database changes waiting or failed", migrations.pending.length + migrations.failed.length],
      ["Desk", "Time zone", appTimeZone()],
      ["Desk", "People who can sign in or be written to", people],
      ["Desk", "Technicians", technicians],
      ["Desk", "Sessions open now", sessions],
      ["Signing in", "A password must have", passwordRule(signIn.minPassword)],
      ["Signing in", "Passwords are stored as", "bcrypt hashes (cost 12); never readable"],
      ["Signing in", "Signed out after (hours without activity)", signIn.idleHours],
      ["Signing in", "Signed out at the latest after (days)", signIn.maxDays],
      ["Signing in", "Two-factor sign-in is required for", twoFactor.required],
      ["Signing in", "Wrong passwords before an address waits", `${ACCOUNT_LIMITS.perAddress} from one address, ${ACCOUNT_LIMITS.perAccount} for one account, in ${ACCOUNT_LIMITS.minutes} minutes`],
      ["Signing in", "Wrong codes before an account waits", `${CODE_LIMITS.perAccount} in ${CODE_LIMITS.minutes} minutes, then longer each time`],
      ["Access", "An access review is due every (days)", REVIEW_EVERY_DAYS],
      ["Privacy", "Privacy notice people must acknowledge", privacy.enabled ? `On, version ${privacy.version}${privacy.publishedAt ? `, since ${privacy.publishedAt}` : ""}` : "Off"],
      ["Keeping", "Trash kept (days)", retention.trashDays],
      ["Keeping", "System log kept (days)", retention.systemLogDays],
      ["Keeping", "Read notifications kept (days)", retention.notificationReadDays],
      ["Keeping", "Audit log", "Kept with no time limit. Setup has no way to edit or delete an entry; anonymizing a person blanks their personal details in the entries about them"],
      ["Backups", "Scheduled", backups.enabled ? `${backups.frequency} at ${backups.time}` : "Not scheduled in Setup"],
      ["Backups", "Kept (days)", backups.keepDays],
      ["Files", "Malware scan of files sent to the desk", scan.enabled ? `On; while the scanner is away files are ${scan.whenDown === "refuse" ? "refused" : "stored without a scan"}` : "Off"],
      ["Monitoring", "Problems are also posted to a channel", yesNo(channel.enabled)],
      ["Password vault", "Switched on", yesNo(vault !== null)],
      ["Password vault", "People who may use it", keepers],
      ["Password vault", "Kept values (passwords, earlier passwords, notes)", vault?.total ?? 0],
      ["Password vault", "Sealed with the key in use", vault?.current ?? 0],
      ["Password vault", "Waiting to be sealed again or not readable", vault ? vault.previous + vault.older + vault.unreadable : 0],
      ["Password vault", "Stays open after a code, in one browser (hours)", UNLOCK_HOURS],
      ["Password vault", "Giving access needs a code no older than (minutes)", FRESH_CODE_MINUTES],
      ["Password vault", "Passwords one person may open before it locks", `${REVEAL_LIMIT.max} in ${REVEAL_LIMIT.minutes} minutes`],
    ],
  };

  const status: Table = {
    name: "02-system-status.csv",
    shows: "The desk's own checks at the moment the pack was made (Setup > System status).",
    headers: ["Check", "State", "Detail"],
    rows: checks.map((c) => [c.label, c.state === "ok" ? "Working" : c.state === "problem" ? "Problem" : c.state === "off" ? "Not watched" : "Not known", shownError(c.detail)]),
  };

  const accountTable: Table = {
    name: "03-accounts.csv",
    shows: "Every account that can do more than a requester, today: its roles, how it signs in, and what the access review would look at.",
    headers: ["Name", "Email", "Type", "Roles", "Setup rights", "Signs in with", "Two-factor", "Last sign-in (UTC)", "Created (UTC)", "To look at"],
    rows: accounts.map((r) => [r.name, r.email, r.userType === "TECHNICIAN" ? "Technician" : "Requester", r.roles.join("; "), r.setupAreas.join("; "), signsInWith(r), r.twoFactor ? "On" : "Off", r.lastLoginAt ? iso(r.lastLoginAt) : "Never", iso(r.createdAt), r.flags.map((f) => FLAG_LABELS[f]).join("; ")]),
  };

  const roles = await db.role.findMany({ orderBy: { name: "asc" }, select: { name: true, isSystem: true, permissions: { orderBy: [{ module: "asc" }, { action: "asc" }], select: { module: true, action: true, scope: true } }, _count: { select: { users: true } } } });
  const roleTable: Table = {
    name: "04-roles.csv",
    shows: "What each role allows, today. One row for each thing a role may do.",
    headers: ["Role", "Built in", "People holding it", "Area", "May", "On"],
    rows: roles.flatMap((r) => (r.permissions.length ? r.permissions.map((p) => [r.name, yesNo(r.isSystem), r._count.users, p.module, p.action, p.scope]) : [[r.name, yesNo(r.isSystem), r._count.users, "", "", ""]])),
  };

  const keyTable: Table = {
    name: "05-api-keys.csv",
    shows: "Every API key that works today. Only the start of a key is here: the desk itself does not keep the key.",
    headers: ["Name", "Starts with", "Acts as", "May", "Made (UTC)", "Made by", "Last used (UTC)", "Ends (UTC)", "To look at"],
    rows: keys.map((k) => [k.name, k.prefix, k.actsAs.name, k.scopes.map((s) => (isScope(s) ? API_SCOPES[s] : s)).join("; "), iso(k.createdAt), k.madeBy ?? "", k.lastUsedAt ? iso(k.lastUsedAt) : "Never", k.expiresAt ? iso(k.expiresAt) : "No end date", k.flags.map((f) => KEY_FLAG_LABELS[f]).join("; ")]),
  };

  const reviews = await db.accessReview.findMany({ where: { createdAt: inPeriod }, orderBy: { createdAt: "asc" }, select: { createdAt: true, reviewerName: true, note: true, summary: true } });
  const reviewTable: Table = {
    name: "06-access-reviews.csv",
    shows: "The access reviews recorded in the period: who looked through the accounts and API keys, and what they found.",
    headers: ["When (UTC)", "Reviewer", "Accounts", "Technicians", "With Setup rights", "Accounts to look at", "API keys", "Keys to look at", "Note"],
    rows: reviews.map((r) => {
      const s = readSummary(r.summary);
      return [iso(r.createdAt), r.reviewerName, s?.accounts ?? "", s?.technicians ?? "", s?.withSetupRights ?? "", s?.flagged ?? "", s?.keys ? s.keys.total : "", s?.keys ? s.keys.flagged : "", r.note ?? ""];
    }),
  };

  const [runs, jobs, drills] = await Promise.all([
    db.backupRun.findMany({ where: { at: inPeriod }, orderBy: { at: "asc" }, take: EVIDENCE_ROW_LIMIT + 1, select: { at: true, name: true, dbBytes: true, filesBytes: true, encrypted: true, dbSha256: true, filesSha256: true } }),
    db.backupJob.findMany({ where: { requestedAt: inPeriod }, orderBy: { requestedAt: "asc" }, take: EVIDENCE_ROW_LIMIT + 1, select: { requestedAt: true, trigger: true, status: true, finishedAt: true, keepDays: true, runName: true, error: true, offsiteStatus: true, offsiteError: true, copyStatus: true, copyError: true } }),
    db.restoreDrill.findMany({ where: { at: inPeriod }, orderBy: { at: "asc" }, select: { at: true, backupName: true, ok: true, seconds: true, summary: true } }),
  ]);
  const backupTable: Table = {
    name: "09-backups.csv",
    shows: "Every backup made in the period, with the SHA-256 of its two files and whether it was encrypted.",
    cut: runs.length > EVIDENCE_ROW_LIMIT,
    headers: ["When (UTC)", "Name", "Database (bytes)", "Files (bytes)", "Encrypted", "Database SHA-256", "Files SHA-256"],
    rows: runs.slice(0, EVIDENCE_ROW_LIMIT).map((r) => [iso(r.at), r.name, r.dbBytes === null ? "" : r.dbBytes.toString(), r.filesBytes === null ? "" : r.filesBytes.toString(), yesNo(r.encrypted), r.dbSha256 ?? "", r.filesSha256 ?? ""]),
  };
  const jobTable: Table = {
    name: "10-backup-schedule.csv",
    shows: "Every backup the schedule or a person asked for in the period, how it ended, and whether its copy off the server arrived.",
    cut: jobs.length > EVIDENCE_ROW_LIMIT,
    headers: ["Asked (UTC)", "By", "Ended", "Finished (UTC)", "Backup", "Kept (days)", "Error", "Copy off the server", "Copy error"],
    rows: jobs.slice(0, EVIDENCE_ROW_LIMIT).map((j) => [iso(j.requestedAt), j.trigger, j.status, iso(j.finishedAt), j.runName ?? "", j.keepDays, shownError(j.error), j.offsiteStatus ?? j.copyStatus ?? "", shownError(j.offsiteError ?? j.copyError)]),
  };
  const drillTable: Table = {
    name: "11-restore-drills.csv",
    shows: "Every time a backup was restored into a copy to prove it works, in the period.",
    headers: ["When (UTC)", "Backup", "Passed", "Took (seconds)", "Summary"],
    rows: drills.map((d) => [iso(d.at), d.backupName, yesNo(d.ok), d.seconds, d.summary]),
  };

  const [logLines, piiLines, exportsMade, vaultEvents] = await Promise.all([
    db.systemLog.findMany({ where: { createdAt: inPeriod, OR: [{ type: "ERROR" }, { subModule: { in: ["System status", "Malware scan"] } }] }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: EVIDENCE_ROW_LIMIT + 1, select: { createdAt: true, type: true, module: true, subModule: true, action: true, message: true, probableCause: true } }),
    db.piiLog.findMany({ where: { createdAt: inPeriod }, orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: EVIDENCE_ROW_LIMIT + 1, select: { createdAt: true, module: true, subModule: true, action: true, message: true, actor: { select: { name: true } } } }),
    db.dataExport.findMany({ where: { createdAt: inPeriod }, orderBy: { createdAt: "asc" }, take: EVIDENCE_ROW_LIMIT + 1, select: { createdAt: true, modules: true, format: true, status: true, counts: true, createdBy: { select: { name: true } } } }),
    db.credentialEvent.groupBy({ by: ["action"], where: { at: inPeriod }, _count: { _all: true }, orderBy: { action: "asc" } }),
  ]);
  const logTable: Table = {
    name: "12-problems-and-alerts.csv",
    shows: "The System log's errors in the period, and every problem the desk announced to its administrators and its end.",
    cut: logLines.length > EVIDENCE_ROW_LIMIT,
    headers: ["When (UTC)", "Kind", "Area", "Part", "What", "Message", "Probable cause"],
    rows: logLines.slice(0, EVIDENCE_ROW_LIMIT).map((l) => [iso(l.createdAt), l.type === "ERROR" ? "Error" : "Information", l.module, l.subModule ?? "", l.action ?? "", shownError(l.message), shownError(l.probableCause)]),
  };
  const piiTable: Table = {
    name: "13-personal-data-log.csv",
    shows: "Each time personal data was exported or changed in bulk in the period (Setup > PII log).",
    cut: piiLines.length > EVIDENCE_ROW_LIMIT,
    headers: ["When (UTC)", "Who", "Area", "Part", "What", "Message"],
    rows: piiLines.slice(0, EVIDENCE_ROW_LIMIT).map((l) => [iso(l.createdAt), l.actor?.name ?? "System", l.module, l.subModule ?? "", l.action, l.message]),
  };
  const exportTable: Table = {
    name: "14-data-exports.csv",
    shows: "Every export of records made in Setup > Export data in the period: who, which modules, how many rows.",
    cut: exportsMade.length > EVIDENCE_ROW_LIMIT,
    headers: ["When (UTC)", "Who", "Modules", "Format", "Ended", "Rows"],
    rows: exportsMade.slice(0, EVIDENCE_ROW_LIMIT).map((e) => [iso(e.createdAt), e.createdBy?.name ?? "", e.modules.join("; "), e.format, e.status, Object.entries((e.counts ?? {}) as Record<string, number>).map(([k, n]) => `${k}: ${n}`).join("; ")]),
  };
  const vaultTable: Table = {
    name: "15-password-vault-use.csv",
    shows: "How often the password vault was used in the period, by kind of use. Counts only: which login and by whom is in the desk's audit log.",
    headers: ["Kind of use", "Times"],
    rows: vaultEvents.map((v) => [v.action, v._count._all]),
  };

  return [
    system,
    status,
    accountTable,
    roleTable,
    keyTable,
    reviewTable,
    await auditTable("07-sign-ins.csv", "Every sign-in, refused sign-in, password change, two-factor event and vault unlock in the period, with the address it came from.", SIGN_IN, period),
    await auditTable("08-access-and-settings-changes.csv", "Every change to accounts, roles, API keys and settings in the period, each export and evidence pack made, and each file the malware scan refused. For a setting, the names of what was saved, not the values. For a saved account, what it says about access (roles, type, whether it may sign in) and the names of the other fields saved.", CHANGES, period),
    backupTable,
    jobTable,
    drillTable,
    logTable,
    piiTable,
    exportTable,
    vaultTable,
  ];
}

const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

export type EvidencePack = { fileName: string; data: Uint8Array; sha256: string; files: { name: string; rows: number; sha256: string; cut: boolean }[] };

/**
 * Makes the pack for `actor`, who the caller has checked holds EVIDENCE_RIGHTS, and writes the audit
 * entry that records it: the period, each file's row count, and the SHA-256 of the whole pack.
 */
export async function buildEvidencePack(actor: { id: string; name: string }, period: EvidencePeriod, now = new Date(), ipAddress?: string | null): Promise<EvidencePack> {
  const made = await tables(period, now);
  const parts = made.map((t) => ({ table: t, text: text(t) }));
  const files = parts.map((p) => ({ name: p.table.name, rows: p.table.rows.length, sha256: sha256(p.text), cut: Boolean(p.table.cut) }));
  const zone = appTimeZone();
  const readme = [
    "EVIDENCE PACK",
    "",
    `Period: ${period.fromDay} to ${period.toDay} (days in the desk's time zone, ${zone})`,
    `Made: ${now.toISOString()} (UTC) by ${actor.name}`,
    "",
    "What this is",
    "Records taken from the service desk itself, for a review of how it is run: who can do what, the reviews of that,",
    "sign-ins and security events, changes to access and settings, backups and restore drills, and the desk's own checks.",
    "Files 01 to 05 show the desk as it is at the moment the pack was made. Files 06 to 15 cover the period.",
    "Every time in the files is in UTC.",
    "",
    "The files",
    ...parts.map((p) => `${p.table.name}  (${p.table.rows.length} ${p.table.rows.length === 1 ? "row" : "rows"}${p.table.cut ? `, CUT at the first ${EVIDENCE_ROW_LIMIT}: make packs for shorter periods to have them all` : ""})\n    ${p.table.shows}`),
    "",
    "Checking that nothing was changed",
    "manifest.csv lists each file with its SHA-256. The SHA-256 of the whole ZIP is written to the desk's audit log",
    "when the pack is made (Setup > Evidence pack lists it): a pack whose SHA-256 is not in that list is not this desk's.",
    "",
    "What is not in here",
    "No password, password hash, two-factor secret, recovery code, session or reset token, API key or server secret,",
    "and nothing from the password vault but counts. Settings are shown by the names of what was saved, not their values.",
    "It does hold personal data: names, mail addresses, the addresses people signed in from, and error texts as the desk",
    "logged them (mail addresses are taken out of those; the subject of a mail may still be quoted).",
    "The whole audit log (every change to every request) is not here: Setup > Audit log exports it.",
    "Not kept by the desk, so not here: written policies, the results of outside security tests, the history of upgrades",
    "(the server's own log), and who held which role on a past day (file 08 has each change instead; people added or",
    "changed by an upload of a list show as one entry with its counts).",
    "",
  ].join("\r\n");
  const manifest = `\uFEFF${[csvLine(["File", "Rows", "Cut short", "SHA-256"]), ...files.map((f) => csvLine([f.name, f.rows, f.cut ? "Yes" : "No", f.sha256]))].join("\r\n")}\r\n`;
  const data = zip([{ name: "00-README.txt", data: readme }, { name: "manifest.csv", data: manifest }, ...parts.map((p) => ({ name: p.table.name, data: p.text }))], now);
  const hash = sha256(data);
  await audit({
    actorId: actor.id,
    action: "evidence.made",
    entityType: "EvidencePack",
    ipAddress: ipAddress ?? null,
    changes: { from: period.fromDay, to: period.toDay, sha256: hash, bytes: data.length, rows: Object.fromEntries(files.map((f) => [f.name, f.rows])), cut: files.filter((f) => f.cut).map((f) => f.name) },
  });
  return { fileName: `evidence-${period.fromDay}-to-${period.toDay}.zip`, data, sha256: hash, files };
}

export type EarlierPack = { at: Date; by: string; from: string; to: string; sha256: string; bytes: number };

/** The packs made before, newest first, from the audit log. */
export async function earlierPacks(take = 20): Promise<EarlierPack[]> {
  const rows = await db.auditLog.findMany({ where: { action: "evidence.made", entityType: "EvidencePack" }, orderBy: { createdAt: "desc" }, take, select: { createdAt: true, changes: true, actor: { select: { name: true } } } });
  return rows.map((r) => {
    const c = (r.changes ?? {}) as { from?: unknown; to?: unknown; sha256?: unknown; bytes?: unknown };
    return { at: r.createdAt, by: r.actor?.name ?? "", from: String(c.from ?? ""), to: String(c.to ?? ""), sha256: String(c.sha256 ?? ""), bytes: typeof c.bytes === "number" ? c.bytes : 0 };
  });
}
