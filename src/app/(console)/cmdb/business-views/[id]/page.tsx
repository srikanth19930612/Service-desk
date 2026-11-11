import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { businessViewWhereFor, canManageViews, ciDistribution, savedPositions, viewAssociations, viewGraphFor, type ViewAssociations } from "@/lib/cmdb/business-views";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { BusinessViewCanvas } from "./canvas";

const ASSOCIATIONS: [keyof ViewAssociations, string][] = [
  ["requests", "Requests"],
  ["problems", "Problems"],
  ["changes", "Changes"],
  ["releases", "Releases"],
  ["contracts", "Contracts"],
];

const heading = "mb-1.5 text-xs font-semibold uppercase tracking-[0.06em] text-sd-muted";

export default async function BusinessViewPage({ params }: PageProps<"/cmdb/business-views/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const where = businessViewWhereFor(user);
  const view = where
    ? await db.businessView.findFirst({
        where: { AND: [where, { id }] },
        include: {
          baseCi: { select: { id: true, name: true, ciType: { select: { name: true } }, state: { select: { name: true, color: true } }, owner: { select: { name: true } } } },
          createdBy: { select: { name: true } },
          updatedBy: { select: { name: true } },
        },
      })
    : null;
  if (!view || !where) notFound();
  const { graph, adjacency, cis } = await viewGraphFor(user, view);
  const [views, types, counts] = await Promise.all([
    db.businessView.findMany({ where, orderBy: { name: "asc" }, select: { id: true, name: true }, take: 200 }),
    db.relationshipType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, inverseName: true } }),
    viewAssociations(user, graph.nodes),
  ]);
  const distribution = ciDistribution(cis);

  const details = (
    <div className="space-y-5 text-[0.8125rem]">
      <section>
        <h3 className={heading}>Details</h3>
        <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1.5">
          <dt className="text-sd-muted">Name</dt>
          <dd>{view.name}</dd>
          <dt className="text-sd-muted">Base CI</dt>
          <dd>
            <Link href={`/cmdb/${view.baseCi.id}`} className="text-indigo-700 hover:underline">
              {view.baseCi.name}
            </Link>{" "}
            <span className="text-sd-muted">({view.baseCi.ciType.name})</span>
          </dd>
          <dt className="text-sd-muted">Created by</dt>
          <dd>
            {view.createdBy?.name ?? "—"}, {formatDateTime(view.createdAt)}
          </dd>
          <dt className="text-sd-muted">Last updated by</dt>
          <dd>
            {view.updatedBy?.name ?? "—"}, {formatDateTime(view.updatedAt)}
          </dd>
          <dt className="text-sd-muted">Description</dt>
          <dd className="whitespace-pre-wrap">{view.description || "—"}</dd>
        </dl>
      </section>
      <section>
        <h3 className={heading}>Base CI</h3>
        <div className="rounded-lg border border-sd-border p-2.5">
          <p className="font-semibold text-sd-title">{view.baseCi.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sd-muted">
            {view.baseCi.ciType.name} <Badge color={view.baseCi.state.color ?? "#64748b"}>{view.baseCi.state.name}</Badge>
          </p>
          <p className="mt-1 text-sd-muted">Owner: {view.baseCi.owner?.name ?? "—"}</p>
        </div>
      </section>
      <section data-item="associations">
        <h3 className={heading}>Associations (open / all)</h3>
        <dl className="grid grid-cols-[7.5rem_1fr] gap-x-3 gap-y-1">
          {ASSOCIATIONS.map(([key, label]) => (
            <div key={key} className="contents">
              <dt className="text-sd-muted">{label}</dt>
              <dd className="tabular-nums" data-count={key}>
                {counts[key] ? `${counts[key].open} / ${counts[key].total}` : "Not available to you"}
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-1.5 text-xs text-sd-muted">Records linked to the CIs the saved view shows you; requests and contracts through the CIs&apos; assets.</p>
      </section>
      <section data-item="distribution">
        <h3 className={heading}>CI distribution</h3>
        <ul className="space-y-1">
          {distribution.map((d) => (
            <li key={d.type} className="flex justify-between gap-3">
              <span>{d.type}</span>
              <span className="tabular-nums">{d.count}</span>
            </li>
          ))}
          <li className="flex justify-between gap-3 border-t border-sd-border pt-1 font-semibold">
            <span>All CIs</span>
            <span className="tabular-nums">{cis.length}</span>
          </li>
        </ul>
      </section>
    </div>
  );

  return (
    <BusinessViewCanvas
      view={{ id: view.id, name: view.name, baseCiId: view.baseCiId, layout: view.layout, expanded: view.expanded, positions: savedPositions(view) }}
      views={views}
      cis={cis}
      adjacency={Object.fromEntries(adjacency)}
      canManage={canManageViews(user)}
      relationshipTypes={types}
      details={details}
    />
  );
}
