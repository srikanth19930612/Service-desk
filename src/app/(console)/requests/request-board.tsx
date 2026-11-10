import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { ActionForm } from "@/components/action-form";
import { db } from "@/lib/db";
import { isOverdueNow, LIST_INCLUDE, SORTS, type ListParams } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { formatDateTime } from "@/lib/time";
import { bulkAction } from "./actions";

const PER_COLUMN = 25;

type Status = { value: string; label: string; statusType: string };

/** Column tints, in turn: a colour per status column so the board reads at a glance. */
const TINTS = ["oklch(60% 0.19 258)", "oklch(72% 0.17 65)", "oklch(58% 0.23 300)", "oklch(64% 0.16 155)", "oklch(66% 0.2 350)", "oklch(65% 0.13 185)"];

/**
 * The request list as a board: one column per status, with the same scope, filters and sort as
 * the list. Moving a card goes through the list's own bulk status action, so closure rules,
 * history and SLA pauses apply exactly as they do there.
 */
export async function RequestBoard({
  where,
  params,
  statuses,
  settings,
  canEdit,
  listHref,
}: {
  where: Prisma.RequestWhereInput;
  params: ListParams;
  statuses: Status[];
  settings: { incidentPrefix: string; servicePrefix: string };
  canEdit: boolean;
  listHref: (statusId: string) => string;
}) {
  const counts = await db.request.groupBy({ by: ["statusId"], where, _count: { _all: true } });
  const countOf = (id: string) => counts.find((c) => c.statusId === id)?._count._all ?? 0;
  // Completed statuses with nothing in them are left out, so open views stay narrow.
  const columns = statuses.filter((s) => (params.statusId ? s.value === params.statusId : s.statusType !== "COMPLETED" || countOf(s.value) > 0));
  const cards = await Promise.all(
    columns.map((s) =>
      db.request.findMany({
        where: { AND: [where, { statusId: s.value }] },
        include: LIST_INCLUDE,
        orderBy: [SORTS[params.sort].orderBy, { number: "desc" }],
        take: PER_COLUMN,
      }),
    ),
  );
  const now = new Date();
  return (
    <div className="overflow-x-auto pb-2">
      <div className="flex min-w-max gap-3">
        {columns.map((s, i) => (
          <section
            key={s.value}
            className="w-[18.5rem] shrink-0 rounded-xl p-1.5"
            style={{ backgroundColor: `color-mix(in oklab, ${s.statusType === "COMPLETED" ? "oklch(64% 0.16 155)" : TINTS[i % TINTS.length]} 9%, var(--color-sd-canvas))` }}
            aria-label={`${s.label}: ${countOf(s.value)} requests`}
          >
            <header className="flex items-center justify-between gap-2 px-2.5 py-2.5 text-[0.875rem] font-extrabold text-sd-title">
              <span className="flex items-center gap-2">
                <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: s.statusType === "COMPLETED" ? "oklch(64% 0.16 155)" : TINTS[i % TINTS.length] }} />
                {s.label}
              </span>
              <span className="rounded-full bg-white px-2 text-[0.75rem] font-bold tabular-nums text-sd-muted">{countOf(s.value)}</span>
            </header>
            <ul className="space-y-2 pb-1">
              {cards[i].map((r) => {
                const overdue = isOverdueNow(r, now);
                return (
                  <li
                    key={r.id}
                    className="rounded-[1rem] bg-white p-3 text-sm shadow-card"
                    style={r.priority?.color ? { boxShadow: `inset 3px 0 0 ${r.priority.color}` } : undefined}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span>{formatRef(r, settings)}</span>
                      {r.priority ? <span title="Priority">{r.priority.name}</span> : null}
                    </div>
                    <Link href={`/requests/${r.number}`} className="mt-1 block font-bold leading-snug text-sd-title hover:text-indigo-700">
                      {r.subject}
                    </Link>
                    <div className="mt-1 text-xs text-slate-500">
                      {r.technician?.name ?? "Unassigned"}
                      {r.resolutionDueAt ? ` · due ${formatDateTime(r.resolutionDueAt)}` : ""}
                      {overdue ? <span className="ml-1 rounded-full bg-red-50 px-2 py-0.5 font-bold text-red-700">Overdue</span> : null}
                    </div>
                    {canEdit ? (
                      <ActionForm action={bulkAction} hideSubmit className="mt-2">
                        <input type="hidden" name="op" value="status" />
                        <input type="hidden" name="ids" value={r.id} />
                        <div className="flex gap-1">
                          <select name="value" defaultValue="" aria-label={`Move ${formatRef(r, settings)} to`} className="min-w-0 flex-1 rounded-[0.5rem] border border-sd-border bg-white px-1.5 py-1 text-xs">
                            <option value="" disabled>
                              Move to…
                            </option>
                            {statuses
                              .filter((o) => o.value !== s.value)
                              .map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                          </select>
                          <button className="rounded-[0.5rem] bg-indigo-50 px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-100">Move</button>
                        </div>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {countOf(s.value) > PER_COLUMN ? (
              <Link href={listHref(s.value)} className="block px-2.5 py-2 text-xs font-bold text-indigo-700 hover:underline">
                See all {countOf(s.value)} in the list
              </Link>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
