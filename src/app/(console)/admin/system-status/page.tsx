import { ActionForm } from "@/components/action-form";
import { Badge, Card, PageHeader, Table, Td } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { appUrl } from "@/lib/mail/outbox";
import { watchRecipients } from "@/lib/monitoring/alerts";
import { byteSize, LIMITS, type CheckState } from "@/lib/monitoring/checks";
import { appVersion, gatherChecks, migrationFacts } from "@/lib/monitoring/gather";
import { JOB_LABELS } from "@/lib/system-log";
import { formatDateTime } from "@/lib/time";
import { checkNowAction } from "./actions";

const STATE: Record<CheckState, { label: string; color: string | null }> = {
  ok: { label: "Working", color: "#16a34a" },
  problem: { label: "Problem", color: "#dc2626" },
  unknown: { label: "Unknown", color: "#d97706" },
  off: { label: "Not watched", color: null },
};

/** Phase 166: Setup > System status. The checks the worker runs every 5 minutes, and what lies behind them. */
export default async function SystemStatusPage() {
  await requireAdmin("admin.data");
  const now = new Date();
  const [checks, states, jobs, backups, drills, migrations, version, recipients] = await Promise.all([
    gatherChecks(now),
    db.monitorState.findMany(),
    db.jobStatus.findMany({ orderBy: { name: "asc" } }),
    db.backupRun.findMany({ orderBy: { at: "desc" }, take: 5 }),
    db.restoreDrill.findMany({ orderBy: { at: "desc" }, take: 5 }),
    migrationFacts(),
    appVersion(),
    watchRecipients(),
  ]);
  const jobLabel = (name: string) => JOB_LABELS[name]?.label ?? name;
  jobs.sort((a, b) => jobLabel(a.name).localeCompare(jobLabel(b.name)));
  const since = new Map(states.filter((s) => s.failing && s.since).map((s) => [s.check, s]));
  const problems = checks.filter((c) => c.state === "problem").length;
  const healthUrl = `${appUrl()}/api/health?worker=required`;

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        title="System status"
        description={`The checks the worker runs every 5 minutes. A problem seen twice in a row is announced once to the people who can open this page, and once more when it is resolved.`}
        actions={
          <ActionForm action={checkNowAction} submitLabel="Check now">
            {null}
          </ActionForm>
        }
      />

      <section aria-labelledby="checks-title" className="space-y-2">
        <h2 id="checks-title" className="text-base font-semibold text-sd-title">
          Checks {problems ? `· ${problems} ${problems === 1 ? "problem" : "problems"}` : "· all working"}
        </h2>
        <Table head={["Check", "State", "Detail", "Problem since"]}>
          {checks.map((c) => {
            const s = since.get(c.key);
            return (
              <tr key={c.key} data-check={c.key}>
                <Td className="font-medium whitespace-nowrap">{c.label}</Td>
                <Td>
                  <Badge color={STATE[c.state].color}>{STATE[c.state].label}</Badge>
                </Td>
                <Td>{c.detail}</Td>
                <Td className="whitespace-nowrap">
                  {s?.since ? formatDateTime(s.since) : "—"}
                  {s?.alertedAt ? <div className="text-xs text-sd-muted">Announced {formatDateTime(s.alertedAt)}</div> : null}
                </Td>
              </tr>
            );
          })}
        </Table>
        <p className="text-xs text-sd-muted">
          {recipients.length
            ? `Problems are announced to ${recipients.slice(0, 5).map((r) => r.name).join(", ")}${recipients.length > 5 ? ` and ${recipients.length - 5} more` : ""}: in the bell, and by mail except for outgoing mail itself.`
            : "Nobody can open this page from a role with Setup > Data, so problems are announced to no one."}
        </p>
      </section>

      <section aria-labelledby="jobs-title" className="space-y-2">
        <h2 id="jobs-title" className="text-base font-semibold text-sd-title">
          Scheduled jobs
        </h2>
        <Table head={["Job", "Last run", "Last success", "Failed in a row", "Last error"]} empty="No scheduled job has run yet: start the worker.">
          {jobs.map((j) => (
            <tr key={j.name}>
              <Td>{jobLabel(j.name)}</Td>
              <Td className="whitespace-nowrap">{formatDateTime(j.lastStartedAt)}</Td>
              <Td className="whitespace-nowrap">{j.lastOkAt ? formatDateTime(j.lastOkAt) : "—"}</Td>
              <Td className={j.failures ? "font-semibold text-red-700" : undefined}>{j.failures}</Td>
              <Td className="max-w-md break-words text-xs">{j.failures && j.lastError ? j.lastError : "—"}</Td>
            </tr>
          ))}
        </Table>
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section aria-labelledby="version-title">
          <Card className="space-y-2 p-4 text-sm">
            <h2 id="version-title" className="text-base font-semibold text-sd-title">
              Version and database
            </h2>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-sd-muted">Version</dt>
              <dd data-testid="app-version">{version}</dd>
              <dt className="text-sd-muted">Node.js</dt>
              <dd>{process.version}</dd>
              <dt className="text-sd-muted">Migrations applied</dt>
              <dd>
                {migrations.applied}
                {migrations.latest ? <span className="block text-xs text-sd-muted break-all">Latest: {migrations.latest}</span> : null}
              </dd>
              <dt className="text-sd-muted">Pending migrations</dt>
              <dd className={migrations.pending.length ? "font-semibold text-red-700" : undefined}>{migrations.pending.length ? migrations.pending.join(", ") : "None"}</dd>
              {migrations.failed.length ? (
                <>
                  <dt className="text-sd-muted">Failed migrations</dt>
                  <dd className="font-semibold text-red-700">{migrations.failed.join(", ")}</dd>
                </>
              ) : null}
            </dl>
          </Card>
        </section>

        <section aria-labelledby="outside-title">
          <Card className="space-y-2 p-4 text-sm">
            <h2 id="outside-title" className="text-base font-semibold text-sd-title">
              Watching from outside
            </h2>
            <p>
              This page cannot warn anyone when the whole server is down. Point an outside uptime monitor at the address below: it answers 200 while the database answers and the worker ran a job in the last {LIMITS.workerLateMinutes} minutes, and 503 otherwise.
            </p>
            <p className="font-mono text-xs break-all" data-testid="health-url">
              {healthUrl}
            </p>
          </Card>
        </section>
      </div>

      <section aria-labelledby="backups-title" className="space-y-2">
        <h2 id="backups-title" className="text-base font-semibold text-sd-title">
          Recent backups
        </h2>
        <Table head={["Finished", "Name", "Database", "Attachments"]} empty="No backup is recorded. scripts/backup.sh records each backup once it has checked it.">
          {backups.map((b) => (
            <tr key={b.id}>
              <Td className="whitespace-nowrap">{formatDateTime(b.at)}</Td>
              <Td className="font-mono text-xs">{b.name}</Td>
              <Td>{byteSize(b.dbBytes)}</Td>
              <Td>{byteSize(b.filesBytes)}</Td>
            </tr>
          ))}
        </Table>
      </section>

      {/* Phase 168: backups proved by restoring them into a throwaway copy (scripts/restore-drill.sh). */}
      <section aria-labelledby="drills-title" className="space-y-2">
        <h2 id="drills-title" className="text-base font-semibold text-sd-title">
          Restore drills
        </h2>
        <Table head={["When", "Backup", "Result", "Restore time", "Detail"]} empty="No restore drill is recorded. scripts/restore-drill.sh restores the newest backup into a throwaway copy, checks it and records the result here.">
          {drills.map((d) => (
            <tr key={d.id} data-drill={d.ok ? "passed" : "failed"}>
              <Td className="whitespace-nowrap">{formatDateTime(d.at)}</Td>
              <Td className="font-mono text-xs">{d.backupName}</Td>
              <Td>
                <Badge color={d.ok ? "#16a34a" : "#dc2626"}>{d.ok ? "Passed" : "Failed"}</Badge>
              </Td>
              <Td className="whitespace-nowrap">{d.seconds >= 120 ? `${Math.floor(d.seconds / 60)} min ${d.seconds % 60} s` : `${d.seconds} s`}</Td>
              <Td className="min-w-[16rem] break-words text-xs">{d.summary}</Td>
            </tr>
          ))}
        </Table>
        <p className="text-xs text-sd-muted">Practise a restore now and then, and after every upgrade of the server: a backup is only as good as the last time it was restored.</p>
      </section>
    </div>
  );
}
