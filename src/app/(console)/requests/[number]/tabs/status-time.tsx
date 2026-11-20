import { Table, Td } from "@/components/ui";
import { requestTimeElapsed } from "@/lib/requests/time-elapsed-data";
import { formatWorking, type ValueTime } from "@/lib/requests/time-elapsed";

/**
 * Phase 244: the reference's Time Elapsed Analysis (Phase 17's Time in status): the request's totals,
 * then its time by status, by group and by technician, in working time of its site's calendar.
 */
export async function StatusTimeTab({ request }: { request: { id: string } }) {
  const t = await requestTimeElapsed(request.id);
  const s = t.summary;
  const figure = (label: string, value: number | null, note?: string) => (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="text-xs text-slate-500">{label}</div>
      <div className="mt-0.5 font-semibold tabular-nums text-slate-800">{formatWorking(value)}</div>
      {note ? <div className="text-xs text-slate-500">{note}</div> : null}
    </div>
  );
  return (
    <div className="space-y-5">
      <p className="text-sm text-slate-500">
        {t.aroundTheClock ? "Every hour counts: the request's site works around the clock." : "Working hours of the request's site (Setup > Operational hours), leaving out nights, days off and holidays."}{" "}
        {t.completed ? "The request's life ends when it was completed." : "The request's life runs until now."}
      </p>
      <section aria-labelledby="elapsed-totals">
        <h3 id="elapsed-totals" className="mb-2 text-sm font-semibold text-slate-800">
          Life of request: {formatWorking(s.life)}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {figure("Total time elapsed", s.total, "Life of the request less time on hold")}
          {figure("On hold time", s.onHold)}
          {figure("Assigned time in groups", s.inGroups)}
          {figure("Assigned time by technicians", s.byTechnicians)}
          {figure("Response time", s.response, `SLA: ${t.sla ?? "N/A"}`)}
          {figure("Resolution time", s.resolution, `SLA: ${t.sla ?? "N/A"}`)}
        </div>
      </section>
      <Breakdown title="Status" rows={t.byStatus} none="—" visits="Times in status" />
      <Breakdown title="Group" rows={t.byGroup} none="No group" visits="Times in group" />
      <Breakdown title="Technician" rows={t.byTechnician} none="Unassigned" visits="Times assigned" />
    </div>
  );
}

/** One breakdown: each value's time and share, the current one marked. */
function Breakdown({ title, rows, none, visits }: { title: string; rows: ValueTime[]; none: string; visits: string }) {
  const total = rows.reduce((n, r) => n + r.minutes, 0) || 1;
  return (
    <section aria-labelledby={`elapsed-${title.toLowerCase()}`}>
      <h3 id={`elapsed-${title.toLowerCase()}`} className="mb-2 text-sm font-semibold text-slate-800">
        By {title.toLowerCase()}
      </h3>
      <Table head={[title, "Time", "Share", visits]}>
        {rows.map((r) => (
          <tr key={r.value ?? ""}>
            <Td>
              <span className="font-medium">{r.value ?? none}</span>
              {r.current ? <span className="ml-2 text-xs text-slate-500">(now)</span> : null}
            </Td>
            <Td className="tabular-nums">{formatWorking(r.minutes)}</Td>
            <Td>
              <div className="flex items-center gap-2">
                <div className="h-2 w-32 rounded bg-slate-100" aria-hidden>
                  <div className="h-2 rounded bg-indigo-500" style={{ width: `${Math.max(2, Math.round((r.minutes / total) * 100))}%` }} />
                </div>
                <span className="text-xs tabular-nums text-slate-500">{Math.round((r.minutes / total) * 100)}%</span>
              </div>
            </Td>
            <Td className="tabular-nums">{r.visits}</Td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
