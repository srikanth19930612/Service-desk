import { ActionForm } from "@/components/action-form";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { savePriorityMatrix } from "./actions";

export default async function PriorityMatrixPage() {
  await requireAdmin("admin.helpdesk");
  const [impacts, urgencies, priorities, cells] = await Promise.all([
    db.impact.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.urgency.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.priority.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    db.priorityMatrix.findMany({ include: { priority: { select: { id: true, name: true, isActive: true } } } }),
  ]);
  const stored = (i: string, u: string) => cells.find((c) => c.impactId === i && c.urgencyId === u);
  const cell = (i: string, u: string) => stored(i, u)?.priorityId ?? "";

  return (
    <div>
      <PageHeader
        title="Priority matrix"
        description="When a request has both impact and urgency, its priority is taken from this grid. Whether people may override it is set under Request settings. Impacts and urgencies switched off are not shown; their cells are kept."
      />
      <ActionForm action={savePriorityMatrix} className="space-y-4">
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="text-sm">
            <thead className="border-b border-sd-border text-left text-xs font-medium text-sd-muted">
              <tr>
                <th className="px-3 py-2">Impact \ Urgency</th>
                {urgencies.map((u) => (
                  <th key={u.id} className="px-3 py-2">
                    {u.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {impacts.map((i) => (
                <tr key={i.id}>
                  <th className="px-3 py-2 text-left font-medium">{i.name}</th>
                  {urgencies.map((u) => (
                    <td key={u.id} className="px-2 py-1">
                      <select
                        name={`cell:${i.id}:${u.id}`}
                        defaultValue={cell(i.id, u.id)}
                        aria-label={`Priority for ${i.name} impact and ${u.name} urgency`}
                        className="rounded border border-slate-300 px-2 py-1"
                      >
                        <option value="">—</option>
                        {priorities.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                        {/* Phase 280: a priority switched off stays this cell's until another is chosen. */}
                        {(() => {
                          const own = stored(i.id, u.id)?.priority;
                          return own && !own.isActive ? <option value={own.id}>{`${own.name} (inactive)`}</option> : null;
                        })()}
                      </select>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ActionForm>
    </div>
  );
}
