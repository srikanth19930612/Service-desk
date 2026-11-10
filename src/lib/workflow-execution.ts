// What the workflow execution view of a change or release shows (Phase 143): its stages in order,
// each with its statuses, where it is now, and the path it has taken.
import { db } from "@/lib/db";
import { executedPath, type PathEvent } from "@/lib/workflow-path";

export type WorkflowStage = { key: string; label: string; statuses: { name: string; color: string | null }[] };

export async function workflowExecution(module: "CHANGE" | "RELEASE", recordId: string, stages: { key: string; label: string }[], current: { stage: string; status: string }) {
  const prefix = module === "CHANGE" ? "change" : "release";
  const [statuses, history] = await Promise.all([
    db.stageStatus.findMany({ where: { module, stage: { in: stages.map((s) => s.key) } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { stage: true, name: true, color: true, systemKey: true, isActive: true } }),
    db.auditLog.findMany({
      where: { entityType: module === "CHANGE" ? "Change" : "Release", entityId: recordId, action: { in: [`${prefix}.status`, `${prefix}.stage`, `${prefix}.sent_back`] } },
      orderBy: { createdAt: "asc" },
      select: { action: true, changes: true },
    }),
  ]);
  const defaults = Object.fromEntries(statuses.filter((s) => s.systemKey === `${s.stage}.default`).map((s) => [s.stage, s.name]));
  const events: PathEvent[] = history.map((h) => ({ action: h.action, changes: ((h.changes ?? {}) as { changes?: PathEvent["changes"] }).changes }));
  const path = executedPath({ stages, defaults, events, current });
  const withStatuses: WorkflowStage[] = stages.map((s) => ({
    ...s,
    // Inactive statuses stay listed only while the record is on one.
    statuses: statuses.filter((x) => x.stage === s.key && (x.isActive || (s.key === current.stage && x.name === current.status))).map((x) => ({ name: x.name, color: x.color })),
  }));
  return { stages: withStatuses, path };
}
