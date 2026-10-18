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
          <section key={s.value} className="w-72 shrink-0 rounded-lg border border-slate-200 bg-slate-100/60" aria-label={`${s.label}: ${countOf(s.value)} requests`}>
            <header className="flex items-center justify-between gap-2 px-3 py-2 text-sm font-semibold">
              <span>{s.label}</span>
              <span className="tabular-nums text-slate-500">{countOf(s.value)}</span>
            </header>
            <ul className="space-y-2 px-2 pb-2">
              {cards[i].map((r) => {
                const overdue = isOverdueNow(r, now);
                return (
                  <li
                    key={r.id}
                    className="rounded-md border border-slate-200 bg-white p-2 text-sm shadow-sm"
                    style={r.priority?.color ? { boxShadow: `inset 3px 0 0 ${r.priority.color}` } : undefined}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span>{formatRef(r, settings)}</span>
                      {r.priority ? <span title="Priority">{r.priority.name}</span> : null}
                    </div>
                    <Link href={`/requests/${r.number}`} className="mt-0.5 block font-medium text-indigo-700 hover:underline">
                      {r.subject}
                    </Link>
                    <div className="mt-1 text-xs text-slate-500">
                      {r.technician?.name ?? "Unassigned"}
                      {r.resolutionDueAt ? ` · due ${formatDateTime(r.resolutionDueAt)}` : ""}
                      {overdue ? <span className="ml-1 rounded bg-red-100 px-1 font-medium text-red-700">Overdue</span> : null}
                    </div>
                    {canEdit ? (
                      <ActionForm action={bulkAction} hideSubmit className="mt-2">
                        <input type="hidden" name="op" value="status" />
                        <input type="hidden" name="ids" value={r.id} />
                        <div className="flex gap-1">
                          <select name="value" defaultValue="" aria-label={`Move ${formatRef(r, settings)} to`} className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-1 py-0.5 text-xs">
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
                          <button className="rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-50">Move</button>
                        </div>
                      </ActionForm>
                    ) : null}
                  </li>
                );
              })}
            </ul>
            {countOf(s.value) > PER_COLUMN ? (
              <Link href={listHref(s.value)} className="block px-3 pb-2 text-xs text-indigo-700 hover:underline">
                See all {countOf(s.value)} in the list
              </Link>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  );
}
