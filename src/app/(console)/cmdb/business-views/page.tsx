import { LayoutGrid, List } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ConfirmButton } from "@/components/action-form";
import { BusinessViewThumbnail } from "@/components/business-view-thumbnail";
import { ListScreen, NewSplitButton, Paging, rowTitleLink, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { cx, Table, Td } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { businessViewWhereFor, canManageViews, savedPositions, viewAssociations, viewGraphFor, type ViewAssociations } from "@/lib/cmdb/business-views";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";
import { formatDateTime } from "@/lib/time";
import { deleteBusinessViewAction } from "./actions";

const COUNTS: [keyof ViewAssociations, string][] = [
  ["requests", "Requests"],
  ["problems", "Problems"],
  ["changes", "Changes"],
  ["releases", "Releases"],
  ["contracts", "Contracts"],
];

export default async function BusinessViewsPage({ searchParams }: PageProps<"/cmdb/business-views">) {
  const user = await requireUser();
  const where = businessViewWhereFor(user);
  if (!where) redirect("/forbidden");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const cards = sp.layout === "cards";
  const page = pageNumber(sp.page);
  // Cards draw each view, so fewer to a page.
  const size = cards ? 12 : 50;
  const filter = { AND: [where, q ? { name: { contains: q, mode: "insensitive" as const } } : {}] };
  const [rows, total] = await Promise.all([
    db.businessView.findMany({
      where: filter,
      orderBy: { name: "asc" },
      take: size,
      skip: (page - 1) * size,
      include: { baseCi: { select: { id: true, name: true, ciType: { select: { name: true } } } }, updatedBy: { select: { name: true } } },
    }),
    db.businessView.count({ where: filter }),
  ]);
  const manage = canManageViews(user);
  const qs = (o: { page?: number; layout?: string | null }) => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    const layout = o.layout === undefined ? (cards ? "cards" : null) : o.layout;
    if (layout) p.set("layout", layout);
    if (o.page && o.page > 1) p.set("page", String(o.page));
    const s = p.toString();
    return `/cmdb/business-views${s ? `?${s}` : ""}`;
  };
  const drawn = cards
    ? await Promise.all(
        rows.map(async (v) => {
          const { graph, cis } = await viewGraphFor(user, v);
          return { graph, names: new Map(cis.map((c) => [c.id, c.name])), counts: await viewAssociations(user, graph.nodes) };
        }),
      )
    : [];
  const layoutLink = (on: boolean, border = true) => cx("flex items-center gap-1 px-2.5", border && "border-l border-sd-input", on ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50");

  return (
    <ListScreen
      selector={
        <ViewSelector
          title="Business views"
          label="Business views"
          count={String(total)}
          crumbs={[
            { label: "CMDB", href: "/cmdb" },
            { label: "Business views", href: "/cmdb/business-views" },
          ]}
        />
      }
      right={
        <nav aria-label="Layout" className="inline-flex h-[2rem] overflow-hidden rounded border border-sd-input bg-white">
          <Link href={qs({ layout: null })} aria-current={cards ? undefined : "page"} title="List view" className={layoutLink(!cards, false)}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List</span>
          </Link>
          <Link href={qs({ layout: "cards" })} aria-current={cards ? "page" : undefined} title="Card view" className={layoutLink(cards)}>
            <LayoutGrid className="h-4 w-4" aria-hidden />
            <span className="sr-only">Cards</span>
          </Link>
        </nav>
      }
      toolbar={
        <>
          <ToolbarSearch label="Search business views" value={q} keep={cards ? { layout: "cards" } : {}} />
          {manage ? <NewSplitButton href="/cmdb/business-views/new" label="New business view" /> : null}
        </>
      }
      paging={<Paging total={total} page={page} size={size} hrefFor={(n) => qs({ page: n })} />}
    >
      {cards ? (
        <div className="px-4 pb-6 md:px-6">
          {rows.length ? (
            <>
              <p className="mb-3 text-xs text-sd-muted">Counts are open / all records linked to the CIs each view shows you.</p>
              <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {/* The title link covers the whole card, so the drawing opens the view too. */}
                {rows.map((v, i) => (
                  <li key={v.id} className="relative flex flex-col overflow-hidden rounded-xl border border-sd-border hover:border-sd-input">
                    <div className="bg-sd-panel p-2">
                      <BusinessViewThumbnail graph={drawn[i].graph} layout={v.layout} positions={savedPositions(v)} names={drawn[i].names} label={`Diagram of ${v.name}`} />
                    </div>
                    <div className="space-y-1 p-3">
                      <h2>
                        <Link href={`/cmdb/business-views/${v.id}`} className={cx(rowTitleLink, "after:absolute after:inset-0")}>
                          {v.name}
                        </Link>
                      </h2>
                      <p className="text-xs text-sd-muted">
                        Base CI {v.baseCi.name} · {drawn[i].graph.nodes.length} {drawn[i].graph.nodes.length === 1 ? "CI" : "CIs"}
                      </p>
                      <dl className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-sd-text">
                        {COUNTS.filter(([key]) => drawn[i].counts[key]).map(([key, label]) => (
                          <div key={key} className="flex gap-1">
                            <dt className="text-sd-muted">{label}</dt>
                            <dd className="tabular-nums">
                              {drawn[i].counts[key]!.open}/{drawn[i].counts[key]!.total}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="py-10 text-center text-sm text-sd-muted">{q ? "No business views match." : "No business views yet."}</p>
          )}
        </div>
      ) : (
        <Table
          flush
          head={["Business view", "Base CI", "Last modified", ...(manage ? [<span key="a" className="sr-only">Actions</span>] : [])]}
          empty={q ? "No business views match." : "No business views yet. A business view draws the CIs around one CI, such as everything a service depends on."}
        >
          {rows.map((v) => (
            <tr key={v.id}>
              <Td>
                <Link href={`/cmdb/business-views/${v.id}`} className={rowTitleLink}>
                  {v.name}
                </Link>
                {v.description ? <p className="mt-0.5 line-clamp-1 text-xs text-sd-muted">{v.description}</p> : null}
              </Td>
              <Td>
                <Link href={`/cmdb/${v.baseCi.id}`} className="text-indigo-700 hover:underline">
                  {v.baseCi.name}
                </Link>
                <span className="text-sd-muted"> · {v.baseCi.ciType.name}</span>
              </Td>
              <Td className="whitespace-nowrap">
                {formatDateTime(v.updatedAt)}
                {v.updatedBy ? <span className="text-sd-muted"> by {v.updatedBy.name}</span> : null}
              </Td>
              {manage ? (
                <Td className="text-right">
                  <div className="flex items-center justify-end gap-2">
                    <Link href={`/cmdb/business-views/${v.id}/edit`} className="text-sm text-indigo-700 hover:underline" aria-label={`Edit ${v.name}`}>
                      Edit
                    </Link>
                    <ConfirmButton action={deleteBusinessViewAction.bind(null, v.id)} label="Delete" variant="ghost" ariaLabel={`Delete ${v.name}`} confirm={`Delete the business view "${v.name}"? The CIs and their relationships stay.`} />
                  </div>
                </Td>
              ) : null}
            </tr>
          ))}
        </Table>
      )}
    </ListScreen>
  );
}
