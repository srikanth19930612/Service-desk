import { db } from "@/lib/db";
import { healthReply, type WorkerState } from "@/lib/monitoring/checks";
import { currentWorkerState } from "@/lib/monitoring/heartbeat";

export const dynamic = "force-dynamic";

/**
 * The database answers, and (Phase 166) whether the worker ran a job in the last 10 minutes.
 * `?worker=required` (for an outside uptime monitor) answers 503 when the worker is late.
 */
export async function GET(request: Request) {
  const workerRequired = new URL(request.url).searchParams.get("worker") === "required";
  let databaseOk = true;
  let worker: WorkerState = "unknown";
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    databaseOk = false;
  }
  // Only the database decides the plain answer: a heartbeat that cannot be read is "unknown".
  if (databaseOk) worker = await currentWorkerState().catch((): WorkerState => "unknown");
  const reply = healthReply(databaseOk, worker, workerRequired);
  return Response.json(reply.body, { status: reply.status });
}
