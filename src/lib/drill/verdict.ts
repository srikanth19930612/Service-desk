// Phase 168: the restore drill's verdict and report, from the facts the copy gave (check.ts) and the
// steps the script timed. Pure.

export type SecretPlace = { place: string; total: number; opened: number };

/** A sealed value (secret-box.ts): "v1:" and base64 holding at least the 12-byte nonce, the 16-byte tag and one byte. */
export const isSealed = (v: string) => /^v1:[A-Za-z0-9+/]+={0,2}$/.test(v) && Buffer.from(v.slice(3), "base64").length >= 29;

/** Every sealed string inside a JSON value. */
export function sealedIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") {
    if (isSealed(value)) out.push(value);
  } else if (Array.isArray(value)) value.forEach((v) => sealedIn(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => sealedIn(v, out));
  return out;
}

export type DrillFacts = {
  /** What the copy holds, for the record (nothing to compare with, so never a failure). */
  counts: Record<string, number>;
  migrations: { applied: number; latest: string | null; pending: string[]; failed: string[] };
  /** Rows of the Attachment table, and those whose file is not in the restored storage. */
  attachments: { rows: number; missing: number; missingExamples: string[] };
  /** Files in the restored storage folder. */
  storageFiles: number;
  /** Saved passwords and keys, by where they are kept: how many opened with the key given. */
  secrets: SecretPlace[];
  /** Whether a settings key was given to the copy at all. */
  keyGiven: boolean;
};

export type DrillSteps = {
  backupName: string;
  dbBytes: number;
  filesBytes: number;
  /** Files in the attachments archive (directories not counted). */
  archiveFiles: number;
  restoreSeconds: number;
  migrateSeconds: number;
  startSeconds: number;
  /** From the start of the restore to the copy answering. */
  totalSeconds: number;
  healthOk: boolean;
  loginOk: boolean;
};

export type DrillVerdict = { ok: boolean; failures: string[]; notes: string[] };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function drillVerdict(f: DrillFacts, s: DrillSteps): DrillVerdict {
  const failures: string[] = [];
  const notes: string[] = [];
  if (f.migrations.failed.length) failures.push(`Migrations failed on the copy: ${f.migrations.failed.join(", ")}.`);
  if (f.migrations.pending.length) failures.push(`Migrations still pending on the copy: ${f.migrations.pending.join(", ")}.`);
  if (!s.healthOk) failures.push("The copy's health check did not answer.");
  if (!s.loginOk) failures.push("The copy's sign-in page did not open.");
  if (f.attachments.missing) {
    failures.push(`${plural(f.attachments.missing, "attachment")} of ${f.attachments.rows} ${f.attachments.missing === 1 ? "has" : "have"} no file in the restored storage (for example ${f.attachments.missingExamples.slice(0, 3).join(", ")}).`);
  }
  if (f.storageFiles < s.archiveFiles) failures.push(`The archive holds ${plural(s.archiveFiles, "file")} but only ${f.storageFiles} came back.`);

  const total = f.secrets.reduce((n, p) => n + p.total, 0);
  const closed = f.secrets.filter((p) => p.opened < p.total);
  if (!total) notes.push("The backup holds no saved passwords or keys, so the settings key was not tested.");
  else if (!f.keyGiven) failures.push(`The backup holds ${plural(total, "saved password or key", "saved passwords and keys")}, but no settings key was given: without it they cannot be opened.`);
  else if (closed.length) {
    failures.push(`The settings key given does not open ${closed.map((p) => `${p.total - p.opened} of ${p.total} in ${p.place}`).join(", ")}.`);
    notes.push("Keep the settings key that was in use when a backup was made together with the backups: without it, a restored desk cannot use its saved passwords and keys.");
  }
  if (f.counts.people === 0) notes.push("The copy holds nobody: is this the right backup?");
  return { ok: failures.length === 0, failures, notes };
}

/** One line for the record and the status page. */
export function drillSummary(v: DrillVerdict, s: DrillSteps): string {
  if (!v.ok) return `Failed: ${v.failures[0]}${v.failures.length > 1 ? ` (and ${plural(v.failures.length - 1, "more problem")})` : ""}`.slice(0, 500);
  return `Restored and working in ${s.totalSeconds} s.`;
}

const secs = (n: number) => (n >= 120 ? `${Math.floor(n / 60)} min ${n % 60} s` : `${n} s`);
const bytes = (n: number) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} bytes`);

const COUNT_LABELS: Record<string, string> = {
  people: "People",
  technicians: "Technicians",
  requesters: "Requesters",
  requests: "Requests",
  problems: "Problems",
  changes: "Changes",
  releases: "Releases",
  assets: "Assets",
  solutions: "Solutions",
  attachments: "Attachments",
};

/** The drill as a Markdown page: verdict first, then the steps, the checks and what the copy holds. */
export function drillReport(f: DrillFacts, s: DrillSteps, v: DrillVerdict, at: Date): string {
  const lines: string[] = [];
  lines.push(`# Restore drill, ${at.toISOString()}`, "");
  lines.push(`Backup \`${s.backupName}\` (database ${bytes(s.dbBytes)}, attachments ${bytes(s.filesBytes)}), restored into a throwaway copy that was then removed.`, "");
  lines.push(`**${v.ok ? "Passed" : "Failed"}.** ${v.ok ? `The backup restored and the copy answered in ${secs(s.totalSeconds)}: about what a real restore would take on this machine.` : "The backup could not be shown to restore fully; see below."}`, "");
  for (const x of v.failures) lines.push(`- ${x}`);
  for (const x of v.notes) lines.push(`- Note: ${x}`);
  if (v.failures.length || v.notes.length) lines.push("");

  lines.push("## Steps", "", "| Step | Time |", "| --- | --- |");
  lines.push(`| Database restored (in one transaction, stopping at the first error) | ${secs(s.restoreSeconds)} |`);
  lines.push(`| Migrations brought it to this version | ${secs(s.migrateSeconds)} |`);
  lines.push(`| Web server started and answered | ${secs(s.startSeconds)} |`);
  lines.push(`| In all | ${secs(s.totalSeconds)} |`, "");

  lines.push("## Checks", "");
  lines.push(`- Health check: ${s.healthOk ? "answered" : "did not answer"}. Sign-in page: ${s.loginOk ? "opened" : "did not open"}.`);
  lines.push(`- Migrations: ${f.migrations.applied} applied${f.migrations.latest ? `, the latest ${f.migrations.latest}` : ""}; ${f.migrations.pending.length} pending, ${f.migrations.failed.length} failed.`);
  lines.push(`- Attachment rows: ${f.attachments.rows}, ${f.attachments.missing} without their file. Files restored: ${f.storageFiles} of ${s.archiveFiles} in the archive.`);
  if (f.secrets.some((p) => p.total)) {
    for (const p of f.secrets.filter((x) => x.total)) lines.push(`- Saved passwords and keys in ${p.place}: ${p.opened} of ${p.total} opened with the settings key given.`);
  } else lines.push("- Saved passwords and keys: none in this backup.");
  lines.push("");

  lines.push("## What the copy held", "", "| | Count |", "| --- | --- |");
  for (const [k, n] of Object.entries(f.counts)) lines.push(`| ${COUNT_LABELS[k] ?? k} | ${n} |`);
  lines.push("");
  lines.push(
    "The copy ran without its worker, on this machine only, so it sent no mail, read no mailbox and called no webhook. The counts are for the record: compare them with the desk the backup came from.",
    "",
  );
  return lines.join("\n");
}

/** The record's INSERT for psql's standard input (values quoted for SQL; no secret is in them). */
export function drillRecordSql(f: DrillFacts, s: DrillSteps, v: DrillVerdict): string {
  const q = (x: string) => `'${x.replace(/'/g, "''")}'`;
  const details = { steps: s, counts: f.counts, migrations: { applied: f.migrations.applied, latest: f.migrations.latest, pending: f.migrations.pending.length, failed: f.migrations.failed.length }, attachments: { rows: f.attachments.rows, missing: f.attachments.missing }, storageFiles: f.storageFiles, secrets: f.secrets, failures: v.failures, notes: v.notes };
  return `INSERT INTO "RestoreDrill" ("backupName", "ok", "seconds", "summary", "details") VALUES (${q(s.backupName)}, ${v.ok}, ${Math.round(s.totalSeconds)}, ${q(drillSummary(v, s))}, ${q(JSON.stringify(details))}::jsonb);\n`;
}

/** The script's step timings from DRILL_STEPS (numbers and the backup's name only). */
export function parseDrillSteps(json: string | undefined): DrillSteps {
  const raw = JSON.parse(json || "{}") as Record<string, unknown>;
  const num = (k: string) => (typeof raw[k] === "number" && Number.isFinite(raw[k]) ? (raw[k] as number) : 0);
  const name = typeof raw.backupName === "string" && /^[A-Za-z0-9._-]{1,80}$/.test(raw.backupName) ? raw.backupName : "unknown";
  return {
    backupName: name,
    dbBytes: num("dbBytes"),
    filesBytes: num("filesBytes"),
    archiveFiles: num("archiveFiles"),
    restoreSeconds: num("restoreSeconds"),
    migrateSeconds: num("migrateSeconds"),
    startSeconds: num("startSeconds"),
    totalSeconds: num("totalSeconds"),
    healthOk: raw.healthOk === true,
    loginOk: raw.loginOk === true,
  };
}
