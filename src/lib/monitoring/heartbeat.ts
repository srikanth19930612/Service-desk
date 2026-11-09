// Phase 166: each scheduled job's last run (JobStatus), written by the worker after every run.
// The newest start is the worker's heartbeat, read by /api/health and Setup > System status.
import { db } from "@/lib/db";
import { workerState, type WorkerState } from "./checks";

/** Records one run. Never throws: a status that cannot be written must not break the job. */
export async function recordJobRun(name: string, startedAt: Date, error: string | null, now = new Date()) {
  try {
    const failed = error !== null;
    const lastError = error?.slice(0, 1000) ?? null;
    await db.jobStatus.upsert({
      where: { name },
      create: { name, lastStartedAt: startedAt, lastOkAt: failed ? null : now, lastFailedAt: failed ? now : null, lastError, failures: failed ? 1 : 0 },
      update: failed ? { lastStartedAt: startedAt, lastFailedAt: now, lastError, failures: { increment: 1 } } : { lastStartedAt: startedAt, lastOkAt: now, failures: 0 },
    });
  } catch (err) {
    console.error("[job-status] could not write", err);
  }
}

/** The newest start of any scheduled job: the worker's heartbeat. */
export async function lastWorkerBeat(): Promise<Date | null> {
  return (await db.jobStatus.aggregate({ _max: { lastStartedAt: true } }))._max.lastStartedAt;
}

export async function currentWorkerState(now = new Date()): Promise<WorkerState> {
  return workerState(await lastWorkerBeat(), now);
}
