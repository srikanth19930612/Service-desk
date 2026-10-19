// Option lists for release forms.
import { db } from "@/lib/db";
import { loadRequestOptions } from "@/lib/requests/options";

export type ReleaseOptions = Awaited<ReturnType<typeof loadReleaseOptions>>;

const sorted = { orderBy: [{ sortOrder: "asc" as const }, { name: "asc" as const }] };

export async function loadReleaseOptions() {
  const [base, risks, closureCodes, statuses, types, reasons] = await Promise.all([
    loadRequestOptions(),
    db.changeRisk.findMany({ where: { isActive: true }, ...sorted }),
    db.releaseClosureCode.findMany({ where: { isActive: true }, ...sorted }),
    db.stageStatus.findMany({ where: { module: "RELEASE", isActive: true }, ...sorted }),
    db.releaseType.findMany({ where: { isActive: true }, ...sorted }),
    db.changeReason.findMany({ where: { isActive: true }, ...sorted }),
  ]);
  return {
    ...base,
    risk: risks.map((r) => ({ value: r.id, label: r.name })),
    releaseClosureCode: closureCodes.map((c) => ({ value: c.id, label: c.name })),
    stageStatus: statuses.map((s) => ({ value: s.id, label: s.name, stage: s.stage, isSystem: s.isSystem })),
    releaseType: types.map((t) => ({ value: t.id, label: t.name })),
    changeReason: reasons.map((r) => ({ value: r.id, label: r.name })),
  };
}
