import { Table, Td } from "@/components/ui";
import { db } from "@/lib/db";
import { formatSpan, movesFromHistory, timeInStatus } from "@/lib/requests/status-time";

/** How long the request has spent in each status, worked out from its history. */
export async function StatusTimeTab({ request }: { request: { id: string; createdAt: Date; status: { name: string } } }) {
  const entries = await db.auditLog.findMany({
    where: { entityType: "Request", entityId: request.id },
    orderBy: { createdAt: "asc" },
    select: { createdAt: true, changes: true },
  });
  const rows = timeInStatus(request.createdAt, movesFromHistory(entries), request.status.name, new Date());
  const total = rows.reduce((s, r) => s + r.ms, 0) || 1;
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-500">Clock time since the request was raised, by status. A status the request went back to counts each stay.</p>
      <Table head={["Status", "Time", "Share", "Times in status"]}>
        {rows.map((r) => (
          <tr key={r.status}>
            <Td>
              <span className="font-medium">{r.status}</span>
              {r.current ? <span className="ml-2 text-xs text-slate-500">(now)</span> : null}
            </Td>
            <Td className="tabular-nums">{formatSpan(r.ms)}</Td>
            <Td>
              <div className="flex items-center gap-2">
                <div className="h-2 w-32 rounded bg-slate-100" aria-hidden>
                  <div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.max(2, Math.round((r.ms / total) * 100))}%` }} />
                </div>
                <span className="text-xs tabular-nums text-slate-500">{Math.round((r.ms / total) * 100)}%</span>
              </div>
            </Td>
            <Td className="tabular-nums">{r.visits}</Td>
          </tr>
        ))}
      </Table>
    </div>
  );
}
