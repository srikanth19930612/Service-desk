import Link from "next/link";
import type { Prisma } from "@/generated/prisma/client";
import { Badge } from "@/components/ui";
import { db } from "@/lib/db";
import { LIST_INCLUDE, SORTS, type ListParams } from "@/lib/requests/queries";
import { formatRef } from "@/lib/requests/ref";
import { formatDateTime } from "@/lib/time";

const PER_GROUP = 10;

/** The request list grouped by request template, biggest group first, with the same filters. */
export async function RequestTemplateView({
  where,
  params,
  settings,
  listHref,
}: {
  where: Prisma.RequestWhereInput;
  params: ListParams;
  settings: { incidentPrefix: string; servicePrefix: string };
  listHref: (templateId: string) => string;
}) {
  const counts = await db.request.groupBy({ by: ["templateId"], where, _count: { _all: true } });
  counts.sort((a, b) => b._count._all - a._count._all);
  const ids = counts.map((c) => c.templateId).filter((x): x is string => Boolean(x));
  const templates = ids.length ? await db.requestTemplate.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }) : [];
  const groups = await Promise.all(
    counts.slice(0, 30).map(async (c) => ({
      key: c.templateId ?? "none",
      name: c.templateId ? (templates.find((t) => t.id === c.templateId)?.name ?? "A removed template") : "No template",
      count: c._count._all,
      rows: await db.request.findMany({
        where: { AND: [where, { templateId: c.templateId }] },
        include: LIST_INCLUDE,
        orderBy: [SORTS[params.sort].orderBy, { number: "desc" }],
        take: PER_GROUP,
      }),
    })),
  );
  if (!groups.length) return <p className="text-sm text-slate-500">No requests match.</p>;
  return (
    <div className="space-y-4">
      {groups.map((g) => (
        <section key={g.key} className="rounded-lg border border-slate-200 bg-white" aria-label={`${g.name}: ${g.count} requests`}>
          <header className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
            <h2 className="text-sm font-semibold">{g.name}</h2>
            <Link href={listHref(g.key)} className="text-xs text-indigo-700 hover:underline">
              {g.count} request{g.count === 1 ? "" : "s"}
              {g.count > PER_GROUP ? " · see all" : ""}
            </Link>
          </header>
          <ul className="divide-y divide-slate-100 text-sm">
            {g.rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2" style={r.priority?.color ? { boxShadow: `inset 3px 0 0 ${r.priority.color}` } : undefined}>
                <Link href={`/requests/${r.number}`} className="min-w-0 text-indigo-700 hover:underline">
                  <span className="text-slate-500">{formatRef(r, settings)}</span> {r.subject}
                </Link>
                <span className="flex items-center gap-2 text-xs text-slate-500">
                  <Badge color={r.status.color}>{r.status.name}</Badge>
                  {r.technician?.name ?? "Unassigned"}
                  {r.resolutionDueAt ? ` · due ${formatDateTime(r.resolutionDueAt)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {counts.length > 30 ? <p className="text-sm text-slate-500">Showing the 30 biggest groups. Narrow the filters to see others.</p> : null}
    </div>
  );
}
