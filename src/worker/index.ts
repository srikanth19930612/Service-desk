// Background worker: run with `npm run worker` alongside the web app.
// Scheduled jobs go through pg-boss, so with several workers each cron run executes once.
import "dotenv/config";
import { PgBoss } from "pg-boss";
import { assertEnvironment } from "@/lib/env-check";
import { deliverQueuedEmails } from "@/lib/mail/deliver";
import { recordError } from "@/lib/monitoring/errors";
import { runLoggedJob } from "@/lib/system-log";
import { JOBS } from "./jobs";
import { refreshDateTimeFormat } from "@/lib/instance";

const EMAIL_INTERVAL_MS = 15_000;
let lastSkip: string | null = null;

async function main() {
  assertEnvironment("worker");
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is not set");

  const boss = new PgBoss({ connectionString, schema: "pgboss" });
  boss.on("error", (err) => {
    console.error("[worker] pg-boss error", err);
    void recordError({ source: "worker", place: "job queue" }, err);
  });
  await boss.start();

  for (const job of JOBS) {
    await boss.createQueue(job.name);
    await boss.schedule(job.name, job.cron, null, { tz: "UTC" });
    await boss.work(job.name, async () => {
      const started = Date.now();
      // Dates in the mails and notes a job writes follow the organisation's format.
      await refreshDateTimeFormat().catch(() => undefined);
      // Jobs that change something, and failures, go to the System log.
      const result = await runLoggedJob(job.name, job.run, job.failedOf);
      console.log(`[worker] ${job.name} done in ${Date.now() - started}ms`, result ?? "");
    });
  }

  // The outbox claims rows atomically, so a simple interval is safe across workers
  // and keeps email latency under the one-minute cron granularity.
  let delivering = false;
  const timer = setInterval(async () => {
    if (delivering) return;
    delivering = true;
    try {
      const r = await deliverQueuedEmails();
      if (r.processed) console.log(`[worker] email: ${r.sent}/${r.processed} sent`);
      // Said once until it changes, not every 15 seconds.
      if (r.skipped && r.skipped !== lastSkip) console.error(`[worker] email: ${r.skipped}`);
      lastSkip = r.skipped ?? null;
    } catch (err) {
      console.error("[worker] email delivery failed", err);
      await recordError({ source: "worker", place: "mail delivery" }, err);
    } finally {
      delivering = false;
    }
  }, EMAIL_INTERVAL_MS);

  console.log(`[worker] started with jobs: ${JOBS.map((j) => j.name).join(", ") || "(none)"}`);

  const shutdown = async () => {
    clearInterval(timer);
    await boss.stop({ graceful: true });
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

// Phase 396: what nothing caught still stops the worker, which then starts afresh; it is kept first.
for (const event of ["uncaughtException", "unhandledRejection"] as const) {
  process.on(event, (err: unknown) => {
    console.error(`[worker] ${event}`, err);
    void recordError({ source: "worker", place: event }, err).finally(() => process.exit(1));
  });
}

main().catch((err) => {
  console.error("[worker] fatal", err);
  process.exit(1);
});
