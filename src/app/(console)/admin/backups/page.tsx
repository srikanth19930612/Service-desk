import { ActionForm, FieldError } from "@/components/action-form";
import { Card, Checkbox, Field, Input, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { allowedBackupRoots, allowedOffsiteAccounts, minKeepDays, nextSlot } from "@/lib/backups/schedule";
import { backupTimerSeen, JOB_STATUS_LABEL, newestBackupEncrypted, OFFSITE_STATUS_LABEL, recentBackupJobs, timerState, type BackupJobStatus } from "@/lib/backups/service";
import { getSetting } from "@/lib/settings";
import { appTimeZone, formatDateTime, WEEKDAYS } from "@/lib/time";
import { backUpNow, saveBackups } from "./actions";

/**
 * Phase 366: Setup > Backups. When backups run, how long they are kept and where, "Back up now",
 * and what the server's backup timer did with each. The timer (scripts/backup.sh --queue, from the
 * server's cron) makes the backups; this page only asks for them.
 */
export default async function BackupsPage() {
  await requireAdmin("admin.data");
  const now = new Date();
  const zone = appTimeZone();
  const [settings, seen, jobs, encrypted] = await Promise.all([getSetting("backups"), backupTimerSeen(), recentBackupJobs(), newestBackupEncrypted()]);
  const roots = allowedBackupRoots();
  const accounts = allowedOffsiteAccounts();
  const state = timerState(seen, now);
  const fewestDays = minKeepDays();
  const next = nextSlot(settings, now, zone);
  const busy = jobs.some((j) => j.status === "PENDING" || j.status === "RUNNING");

  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Backups" description="When the database and the attachments are backed up, where the backups go and how long they are kept." />

      <section aria-labelledby="timer-title">
        <Card className="space-y-2 p-5">
          <h2 id="timer-title" className="font-semibold">
            The server&apos;s backup timer
          </h2>
          <p data-testid="backup-timer" data-state={state} className={state === "ok" ? "text-[0.875rem] text-emerald-700" : "text-[0.875rem] font-medium text-amber-700"}>
            {state === "never"
              ? "The server's backup timer has never checked in, so no backup asked for here runs yet. Its owner installs it once (docs/DEPLOYMENT.md, Backups)."
              : state === "late"
                ? `The server's backup timer last checked in at ${formatDateTime(seen)}. It checks in every five minutes, so it has stopped: backups asked for here wait until it runs again.`
                : `The server's backup timer last checked in at ${formatDateTime(seen)}.`}
          </p>
          <p data-testid="next-backup" className="text-[0.875rem] text-slate-600">
            {next ? `Next scheduled backup: ${formatDateTime(next)}.` : "Scheduled backups are off. Backups run only when asked for below, or when the server's own schedule runs scripts/backup.sh."}
          </p>
        </Card>
      </section>

      <section aria-labelledby="schedule-title">
        <Card className="p-5">
          <h2 id="schedule-title" className="mb-1 font-semibold">
            Schedule
          </h2>
          <p className="mb-4 text-[0.8125rem] text-slate-600">Times are in the desk&apos;s time zone, {zone}. A changed schedule starts from now: a time already passed today waits for its next turn.</p>
          <ActionForm action={saveBackups}>
            <Checkbox name="enabled" label="Back up on a schedule" defaultChecked={settings.enabled} />
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-slate-700">How often</legend>
              <label className="flex items-center gap-2 text-[0.875rem]">
                <input type="radio" name="frequency" value="daily" defaultChecked={settings.frequency === "daily"} className="h-4 w-4 accent-indigo-600" />
                Every day
              </label>
              <label className="flex items-center gap-2 text-[0.875rem]">
                <input type="radio" name="frequency" value="weekly" defaultChecked={settings.frequency === "weekly"} className="h-4 w-4 accent-indigo-600" />
                On these days
              </label>
              <FieldError name="frequency" />
              <div role="group" aria-label="Days of the week" className="flex flex-wrap gap-x-4 gap-y-1 pl-6">
                {WEEKDAYS.map((day, i) => (
                  <Checkbox key={day} name="weekdays" value={String(i)} label={day} defaultChecked={settings.weekdays.includes(i)} />
                ))}
              </div>
              <FieldError name="weekdays" />
            </fieldset>
            <Field label="At" name="time" hint="24-hour clock, such as 02:15. A quiet hour is best: the backup reads the whole database.">
              <Input name="time" type="time" defaultValue={settings.time} required className="w-32" />
              <FieldError name="time" />
            </Field>
            <Field label="Keep backups for (days)" name="keepDays" hint={`Older backups in the folder are deleted after each new one. The two newest are always kept. At least ${fewestDays} days, a limit set on the server.`}>
              <Input name="keepDays" type="number" min={fewestDays} max={3650} step={1} defaultValue={Math.max(settings.keepDays, fewestDays)} required className="w-32" />
              <FieldError name="keepDays" />
            </Field>
            <Field
              label="Folder on the server"
              name="folder"
              hint={
                roots.length
                  ? `Empty: the installation's own backups folder. Otherwise a full path inside ${roots.join(", ")}.`
                  : "Empty: the installation's own backups folder. The server allows no other folder yet: its owner can list more in BACKUP_FOLDERS (.env.deploy)."
              }
            >
              <Input name="folder" defaultValue={settings.folder} placeholder="backups (in the installation folder)" maxLength={200} list="backup-roots" className="font-mono" />
              <datalist id="backup-roots">
                {roots.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
              <FieldError name="folder" />
            </Field>
            {/* Phase 396: the shared folder is the server owner's to name, not an administrator's. */}
            <p data-testid="copy-folder" className="text-[0.8125rem] text-slate-600">
              {process.env.BACKUP_COPY_DIR?.trim()
                ? `Each backup is also copied to the shared folder ${process.env.BACKUP_COPY_DIR.trim()}, set on the server.`
                : "Each backup can also be copied to a shared folder on another machine: the server's owner names it in BACKUP_COPY_DIR (docs/DEPLOYMENT.md, section 5)."}
            </p>
            {/* Phase 413: the passphrase is the server owner's, like the shared folder. */}
            <p data-testid="backup-encryption" data-encrypted={encrypted ? "yes" : "no"} className="text-[0.8125rem] text-slate-600">
              {encrypted
                ? "Backups are encrypted with the passphrase kept on the server, and so is every copy of them. Keep a copy of the passphrase off the server: without it the backups cannot be opened."
                : encrypted === null
                  ? "Backups can be encrypted: the server's owner names a passphrase file in BACKUP_PASSPHRASE_FILE (docs/DEPLOYMENT.md, section 5)."
                  : "Backups are not encrypted: whoever gets hold of a backup file can read everything in it. The server's owner names a passphrase file in BACKUP_PASSPHRASE_FILE (docs/DEPLOYMENT.md, section 5)."}
            </p>
            {/* Phase 382: a copy of each backup off the server, made by the timer right after the backup. */}
            <fieldset className="space-y-3 rounded-md border border-slate-200 p-3">
              <legend className="px-1 text-sm font-medium text-slate-700">Off-site copy</legend>
              <p className="text-[0.8125rem] text-slate-600">
                A backup on the same disk does not survive the loss of that disk. Right after each backup, the server can copy it to an Azure storage container, signed in as
                the server&apos;s own managed identity: no storage key is kept anywhere.
                {accounts.length
                  ? ` The server allows: ${accounts.join(", ")}.`
                  : " The server allows no storage account yet: its owner lists them in BACKUP_OFFSITE_ACCOUNTS (.env.deploy)."}
              </p>
              <Checkbox name="offsite" label="Copy each backup to Azure storage" defaultChecked={settings.offsite} />
              <Field label="Storage account" name="offsiteAccount">
                <Input id="offsiteAccount" name="offsiteAccount" defaultValue={settings.offsiteAccount} maxLength={24} list="offsite-accounts" className="w-64 font-mono" />
                <datalist id="offsite-accounts">
                  {accounts.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
                <FieldError name="offsiteAccount" />
              </Field>
              <Field label="Container" name="offsiteContainer" hint="The server's managed identity needs the role Storage Blob Data Contributor on it (docs/SERVER-SETUP-AZURE.md, step 8).">
                <Input id="offsiteContainer" name="offsiteContainer" defaultValue={settings.offsiteContainer} maxLength={63} className="w-64 font-mono" />
                <FieldError name="offsiteContainer" />
              </Field>
            </fieldset>
          </ActionForm>
        </Card>
      </section>

      <section aria-labelledby="now-title">
        <Card className="p-5">
          <h2 id="now-title" className="mb-1 font-semibold">
            Back up now
          </h2>
          <p className="mb-3 text-[0.8125rem] text-slate-600">A backup into the folder above, kept for the days above. The server starts it within five minutes.</p>
          <ActionForm action={backUpNow} submitLabel="Back up now">
            {busy ? <p className="text-[0.8125rem] text-slate-600">A backup is waiting or running; a new one can be asked for once it finishes.</p> : null}
          </ActionForm>
        </Card>
      </section>

      <section aria-labelledby="history-title" className="space-y-2">
        <h2 id="history-title" className="text-base font-semibold text-sd-title">
          Backups asked for
        </h2>
        <Table head={["Asked for", "By", "Folder", "Status", "Finished", "Copy off the server"]} empty="No backup has been asked for here yet.">
          {jobs.map((j) => (
            <tr key={j.id} data-status={j.status}>
              <Td>{formatDateTime(j.requestedAt)}</Td>
              <Td>{j.trigger === "schedule" ? "Schedule" : (j.requestedBy?.name ?? "Someone since removed")}</Td>
              <Td className="min-w-[6rem] font-mono text-xs [overflow-wrap:anywhere]">{j.folder || "backups"}</Td>
              <Td>
                {JOB_STATUS_LABEL[j.status as BackupJobStatus] ?? j.status}
                {/* The backup's name when done; why it failed otherwise. */}
                {j.error ? <p className="mt-1 text-xs text-red-700">{j.error}</p> : j.runName ? <p className="mt-1 font-mono text-xs text-slate-500">{j.runName}</p> : null}
              </Td>
              <Td>{j.finishedAt ? formatDateTime(j.finishedAt) : "—"}</Td>
              <Td data-offsite={j.offsiteStatus ?? ""}>
                {j.offsiteStatus ? (OFFSITE_STATUS_LABEL[j.offsiteStatus] ?? j.offsiteStatus) : j.offsiteAccount ? (j.status === "DONE" || j.status === "FAILED" || j.status === "EXPIRED" ? "Not made" : "After the backup") : j.copyStatus ? null : "—"}
                {j.offsiteAccount ? <p className="mt-1 font-mono text-xs text-slate-500">{`${j.offsiteAccount}/${j.offsiteContainer}`}</p> : null}
                {j.offsiteError ? <p className="mt-1 text-xs text-red-700">{j.offsiteError.charAt(0).toUpperCase() + j.offsiteError.slice(1)}</p> : null}
                {/* Phase 396: the copy to the shared folder. */}
                {j.copyStatus ? <p data-copy={j.copyStatus}>Shared folder: {(OFFSITE_STATUS_LABEL[j.copyStatus] ?? j.copyStatus).toLowerCase()}</p> : null}
                {j.copyError ? <p className="mt-1 text-xs text-red-700">{j.copyError}</p> : null}
              </Td>
            </tr>
          ))}
        </Table>
        <p className="text-xs text-slate-500">
          Every backup, including those run on the server by hand, is listed under Setup &gt; System status with its size. A server that copies its backups off-site from its own cron line (docs/SERVER-SETUP-AZURE.md, step 8) keeps doing so; with the off-site copy above on, that line only repeats work.
        </p>
      </section>
    </div>
  );
}
