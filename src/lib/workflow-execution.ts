// What the workflow execution view of a change or release shows (Phase 143): its stages in order,
// each with its statuses, where it is now, and the path it has taken.
import { flowOffers, type ChangeFlow } from "@/lib/changes/flow";
import { db } from "@/lib/db";
import { executedPath, type PathEvent } from "@/lib/workflow-path";

export type WorkflowStage = { key: string; label: string; statuses: { name: string; color: string | null }[] };

/**
 * Phase 404: `flow` is the change's workflow's own (null: none). It decides which statuses are the
 * workflow's, which one a stage starts on, and, as CAB evaluation is then part of the drawn path,
 * the CAB's waiting status and its decision count as passed.
 */
export async function workflowExecution(module: "CHANGE" | "RELEASE", recordId: string, stages: { key: string; label: string }[], current: { stage: string; status: string }, flow: ChangeFlow | null = null) {
  const prefix = module === "CHANGE" ? "change" : "release";
  const [statuses, history] = await Promise.all([
    db.stageStatus.findMany({ where: { module, stage: { in: stages.map((s) => s.key) } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, stage: true, name: true, color: true, systemKey: true, isActive: true, listedOnly: true } }),
    db.auditLog.findMany({
      where: { entityType: module === "CHANGE" ? "Change" : "Release", entityId: recordId, action: { in: [`${prefix}.status`, `${prefix}.stage`, `${prefix}.sent_back`, ...(flow ? ["cab.approved", "cab.rejected"] : [])] } },
      orderBy: { createdAt: "asc" },
      select: { action: true, changes: true },
    }),
  ]);
  /** The name of the status the engine sets at a point: the workflow's own, else the built-in one. */
  const entered = (key: string) => (flow?.entry[key] ? statuses.find((s) => s.id === flow.entry[key]) : undefined)?.name ?? statuses.find((s) => s.systemKey === key)?.name;
  const defaults = Object.fromEntries(stages.map((s) => [s.key, entered(`${s.key}.default`) ?? (flow && s.key === "cab" ? entered("cab.pending") : undefined)]));
  const events: PathEvent[] = history.map((h) =>
    h.action.startsWith("cab.") ? { action: `${prefix}.status`, changes: [{ field: "statusId", to: entered(h.action) }] } : { action: h.action, changes: ((h.changes ?? {}) as { changes?: PathEvent["changes"] }).changes },
  );
  const path = executedPath({ stages, defaults, events, current });
  const withStatuses: WorkflowStage[] = stages.map((s) => ({
    ...s,
    // Inactive statuses, and ones the workflow does not offer, stay listed only while the record is on one.
    statuses: statuses.filter((x) => x.stage === s.key && ((x.isActive && flowOffers(flow, x)) || (s.key === current.stage && x.name === current.status))).map((x) => ({ name: x.name, color: x.color })),
  }));
  return { stages: withStatuses, path };
}
