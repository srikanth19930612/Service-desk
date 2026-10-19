// The request list as cards (the reference's card view) and as the compact list beside the
// preview pane in the split view. Server-safe: no hooks.
import Link from "next/link";
import { Badge } from "@/components/ui";
import type { RequestRow } from "./request-table";

export function RequestCards({ rows, compact = false, open = null }: { rows: RequestRow[]; compact?: boolean; open?: number | null }) {
  if (!rows.length) return <p className="px-4 py-10 text-center text-[13px] text-sd-muted">No requests match.</p>;
  if (compact) {
    return (
      <ul className="divide-y divide-sd-border" aria-label="Requests">
        {rows.map((r) => (
          <li key={r.id} className={r.number === open ? "bg-indigo-50/70" : "hover:bg-sd-canvas"}>
            <Link href={r.quickViewHref} aria-current={r.number === open ? "true" : undefined} className="block px-4 py-2.5">
              <div className="flex items-center justify-between gap-2 text-[12px] text-slate-500">
                <span>{r.ref}</span>
                <span>{r.created}</span>
              </div>
              <div className="truncate text-[13px] font-medium text-slate-800">{r.subject}</div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[12px] text-slate-600">
                <Badge color={r.status.color}>{r.status.name}</Badge>
                <span>{r.requester}</span>
                {r.technician ? <span>→ {r.technician}</span> : null}
              </div>
            </Link>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Requests">
      {rows.map((r) => (
        <li key={r.id} className="rounded-lg border border-sd-border bg-white p-3" style={r.priority?.color ? { boxShadow: `inset 3px 0 0 ${r.priority.color}` } : undefined}>
          <div className="flex items-center justify-between gap-2 text-[12px] text-slate-500">
            <span>{r.ref}</span>
            <Badge color={r.status.color}>{r.status.name}</Badge>
          </div>
          <Link href={`/requests/${r.number}`} className="mt-1 block text-[13px] font-medium text-slate-800 hover:text-indigo-700 hover:underline">
            {r.subject}
          </Link>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
            <dt className="text-slate-500">Requester</dt>
            <dd>{r.requester}</dd>
            <dt className="text-slate-500">Technician</dt>
            <dd>{r.technician ?? <span className="text-slate-400">Unassigned</span>}</dd>
            <dt className="text-slate-500">Priority</dt>
            <dd>{r.priority ? <Badge color={r.priority.color}>{r.priority.name}</Badge> : "—"}</dd>
            <dt className="text-slate-500">Due by</dt>
            <dd>
              {r.dueBy ?? "—"}
              {r.overdue ? <span className="ml-1 rounded bg-red-100 px-1 text-[11px] font-medium text-red-700">Overdue</span> : null}
            </dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}
