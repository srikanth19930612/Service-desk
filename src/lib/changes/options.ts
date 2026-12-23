// Option lists for change forms.
import { db } from "@/lib/db";
import { loadRequestOptions } from "@/lib/requests/options";

export type ChangeOptions = Awaited<ReturnType<typeof loadChangeOptions>>;

const sorted = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };

export async function loadChangeOptions() {
  const [base, types, workflows, risks, reasons, closureCodes, cabs, statuses, downtimeTypes] = await Promise.all([
    loadRequestOptions(),
    db.changeType.findMany({ where: { isActive: true }, ...sorted }),
    db.changeWorkflow.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.changeRisk.findMany({ where: { isActive: true }, ...sorted }),
    db.changeReason.findMany({ where: { isActive: true }, ...sorted }),
    db.changeClosureCode.findMany({ where: { isActive: true }, ...sorted }),
    db.cab.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    db.stageStatus.findMany({ where: { module: "CHANGE", isActive: true }, ...sorted }),
    db.downtimeType.findMany({ where: { isActive: true }, ...sorted }),
  ]);
  const opt = (rows: { id: string; name: string }[]) => rows.map((r) => ({ value: r.id, label: r.name }));
  return {
    ...base,
    changeType: types.map((t) => ({ value: t.id, label: t.name, workflowId: t.workflowId, color: t.color })),
    workflow: workflows.map((w) => ({ value: w.id, label: w.name, stages: w.stages })),
    risk: opt(risks),
    reason: opt(reasons),
    changeClosureCode: opt(closureCodes),
    cab: opt(cabs),
    downtimeType: opt(downtimeTypes),
    stageStatus: statuses.map((s) => ({ value: s.id, label: s.name, stage: s.stage, isSystem: s.isSystem, systemKey: s.systemKey, listedOnly: s.listedOnly })),
  };
}
