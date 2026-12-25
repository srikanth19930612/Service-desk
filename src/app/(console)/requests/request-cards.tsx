// The request list as cards (the reference's card view) and as the compact list beside the
// preview pane in the split view. Server-safe: no hooks.
import { Shield } from "lucide-react";
import Link from "next/link";
import { ModuleIcon } from "@/components/screens";
import { Badge, cx, EmptyNote } from "@/components/ui";
import { colourStyle } from "@/lib/row-colours";
import type { RequestRow } from "./request-table";

const kindIcon = (r: RequestRow) => (r.kind === "INCIDENT" ? "incident" : "service");

/** Phase 231: a card's row colour, laid over its white background (so the page's grey stays out). */
function tint(colour: string, opacity: number) {
  const s = colourStyle(colour, opacity);
  return { backgroundImage: `linear-gradient(${s.backgroundColor}, ${s.backgroundColor})`, ...(s.color ? { color: s.color } : {}) };
}

/** The technician's online dot (aria-hidden; the title says it), or nothing when unassigned. */
function PresenceDot({ online }: { online: boolean }) {
  return <span aria-hidden title={online ? "Online" : "Offline"} className={cx("h-[7px] w-[7px] shrink-0 rounded-full", online ? "bg-sd-ok" : "bg-slate-300")} />;
}

export function RequestCards({
  rows,
  compact = false,
  open = null,
  opacity = 100,
}: {
  rows: RequestRow[];
  compact?: boolean;
  open?: number | null;
  /** Phase 231: the row colours' opacity, for the cards a colour applies to (row.colour). */
  opacity?: number;
}) {
  if (!rows.length) return <div className="px-4 py-10 text-center text-[0.8667rem] text-sd-muted"><EmptyNote>No requests match.</EmptyNote></div>;
  if (compact) {
    return (
      <ul className="divide-y divide-sd-border" aria-label="Requests">
        {rows.map((r) => (
          <li key={r.id} className={r.number === open ? "bg-indigo-50/70" : "hover:bg-sd-canvas"}>
            {/* The whole row is the link here, so the icons inside it are decorative. */}
            <Link href={r.quickViewHref} aria-current={r.number === open ? "true" : undefined} className="flex gap-2 px-4 py-2.5">
              <span className="mt-0.5 flex shrink-0">
                <ModuleIcon module={kindIcon(r)} decorative />
              </span>
              <span className="block min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2 text-[0.8rem] text-slate-500">
                  <span>{r.ref}</span>
                  <span>{r.created}</span>
                </span>
                <span className="block truncate text-[0.8667rem] font-medium text-slate-800">{r.subject}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[0.8rem] text-slate-600">
                  <Badge color={r.status.color}>{r.status.name}</Badge>
                  <span className="inline-flex items-center gap-1">
                    {r.requesterVip ? (
                      <>
                        <Shield className="h-3.5 w-3.5 fill-violet-600 text-violet-600" aria-hidden />
                        <span className="sr-only">VIP</span>
                      </>
                    ) : null}
                    {r.requester}
                  </span>
                  {r.technician ? (
                    <span className="inline-flex items-center gap-1">
                      → <PresenceDot online={r.technicianOnline} />
                      {r.technician}
                    </span>
                  ) : null}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Requests">
      {rows.map((r) => (
        <li
          key={r.id}
          data-colour={r.colour ?? undefined}
          className="rounded-lg border border-sd-border bg-white p-3"
          style={{ ...(r.priority?.color ? { boxShadow: `inset 3px 0 0 ${r.priority.color}` } : {}), ...(r.colour ? tint(r.colour, opacity) : {}) }}
        >
          <div className="flex items-center justify-between gap-2 text-[0.8rem] text-slate-500">
            <span>{r.ref}</span>
            <Badge color={r.status.color}>{r.status.name}</Badge>
          </div>
          <div className="mt-1 flex items-start gap-2">
            {/* Outside the link, so the link's name stays the subject. */}
            <span className="mt-px flex shrink-0">
              <ModuleIcon module={kindIcon(r)} />
            </span>
            <Link href={`/requests/${r.number}`} className="text-[0.8667rem] font-medium text-slate-800 hover:text-indigo-700 hover:underline">
              {r.subject}
            </Link>
          </div>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[0.8rem]">
            <dt className="text-slate-500">Requester</dt>
            <dd className="flex items-center gap-1.5">
              {r.requesterVip ? (
                <span role="img" aria-label="VIP" title="VIP" className="inline-flex">
                  <Shield className="h-3.5 w-3.5 fill-violet-600 text-violet-600" aria-hidden />
                </span>
              ) : null}
              {r.requester}
            </dd>
            <dt className="text-slate-500">Technician</dt>
            <dd className="flex items-center gap-1.5">
              {r.technician ? (
                <>
                  <PresenceDot online={r.technicianOnline} />
                  {r.technician}
                </>
              ) : (
                <span className="text-sd-text">Unassigned</span>
              )}
            </dd>
            <dt className="text-slate-500">Priority</dt>
            <dd>
              {r.priority ? (
                <Badge color={r.priority.color} shape="square">
                  {r.priority.name}
                </Badge>
              ) : (
                "—"
              )}
            </dd>
            <dt className="text-slate-500">Due by</dt>
            <dd>
              {r.dueBy ?? "—"}
              {r.overdue ? <span className="ml-1 rounded bg-red-100 px-1 text-[0.75rem] font-medium text-red-700">Overdue</span> : null}
            </dd>
          </dl>
        </li>
      ))}
    </ul>
  );
}
