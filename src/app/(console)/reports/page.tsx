import Link from "next/link";
import { redirect } from "next/navigation";
import { ButtonLink, Card, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { availableDatasets, DATASETS } from "@/lib/reports/datasets";
import { LIBRARY } from "@/lib/reports/library";

export default async function ReportsPage() {
  const user = await requireUser();
  if (!can(user, "reports", "view")) redirect("/forbidden");
  const allowed = new Set(availableDatasets(user).map((d) => d.key));
  const saved = await db.report.findMany({
    where: { OR: [{ ownerId: user.id }, { isShared: true }] },
    orderBy: { name: "asc" },
    include: { owner: { select: { name: true } }, _count: { select: { schedules: true } } },
  });
  const library = LIBRARY.filter((l) => allowed.has(l.config.dataset));
  const byDataset = [...new Set(library.map((l) => l.config.dataset))];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports"
        description="Ready-made reports and your own. Every report only counts what you are allowed to see."
        actions={can(user, "reports", "create") ? <ButtonLink href="/reports/new">New report</ButtonLink> : null}
      />
      <section>
        <h2 className="mb-2 font-semibold">Saved reports</h2>
        {saved.length ? (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {saved.map((r) => (
              <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-2.5 text-sm">
                <Link href={`/reports/${r.id}`} className="font-medium text-indigo-700 hover:underline">
                  {r.name}
                </Link>
                <span className="text-xs text-slate-500">
                  {DATASETS[(r.config as { dataset: string }).dataset]?.label ?? "Unknown data"}
                  {r.ownerId === user.id ? " · yours" : ` · by ${r.owner.name}`}
                  {r.isShared ? " · shared" : ""}
                  {r._count.schedules ? " · emailed on a schedule" : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No saved reports yet. Open one below or build your own, then save it.</p>
        )}
      </section>
      <section className="space-y-4">
        <h2 className="font-semibold">Report library</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {byDataset.map((ds) => (
            <Card key={ds} className="p-4">
              <h3 className="mb-2 text-sm font-semibold">{DATASETS[ds].label}</h3>
              <ul className="space-y-1.5 text-sm">
                {library
                  .filter((l) => l.config.dataset === ds)
                  .map((l) => (
                    <li key={l.key}>
                      <Link href={`/reports/lib/${l.key}`} className="text-indigo-700 hover:underline">
                        {l.name}
                      </Link>
                      <span className="text-slate-500"> · {l.description}</span>
                    </li>
                  ))}
              </ul>
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
