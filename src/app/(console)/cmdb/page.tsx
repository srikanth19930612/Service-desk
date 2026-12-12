import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { FilterPanel, ListScreen, listToolButton, NewSplitButton, Paging, rowTitleLink, TreeScreen, ViewSelector, type Crumb } from "@/components/screens";
import { AutoSubmitSelect, ToolbarSearch } from "@/components/screens-client";
import { TreePanel, type TreeNode } from "@/components/tree-panel";
import { Badge, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { baselineConfigWhereFor } from "@/lib/cmdb/baselines";
import { businessViewWhereFor } from "@/lib/cmdb/business-views";
import { ciWhereFor } from "@/lib/cmdb/service";
import { ciFilterWhere, ciSiteOf, cmdbListHref } from "@/lib/cmdb/list-filter";
import { FilterChips } from "@/components/filter-chips";
import { db } from "@/lib/db";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 50;

type CiTypeRow = { id: string; name: string; parentId: string | null };

/** The CI types as a tree (by parent), each with its own count; the current type's parents start unfolded. */
function typeNodes(types: CiTypeRow[], counts: Map<string, number>, current: string): TreeNode[] {
  const known = new Set(types.map((t) => t.id));
  const childrenOf = new Map<string | null, CiTypeRow[]>();
  for (const t of types) {
    // A type whose parent is inactive or gone sits at the top.
    const parent = t.parentId && known.has(t.parentId) && t.parentId !== t.id ? t.parentId : null;
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), t]);
  }
  const holdsCurrent = (nodes: TreeNode[]): boolean => nodes.some((n) => n.current || holdsCurrent(n.children ?? []));
  const placed = new Set<string>();
  const node = (t: CiTypeRow): TreeNode => {
    placed.add(t.id);
    const children = (childrenOf.get(t.id) ?? []).filter((c) => !placed.has(c.id)).map(node);
    return {
      key: t.id,
      label: t.name,
      href: `/cmdb?type=${encodeURIComponent(t.id)}`,
      count: counts.get(t.id) ?? 0,
      icon: "boxes",
      current: t.id === current,
      open: t.id === current || holdsCurrent(children),
      children,
    };
  };
  const roots = (childrenOf.get(null) ?? []).map(node);
  // Types caught in a parent loop never hang under the top; show them there.
  for (const t of types) if (!placed.has(t.id)) roots.push(node(t));
  return roots;
}

export default async function CmdbPage({ searchParams }: PageProps<"/cmdb">) {
  const user = await requireUser();
  const scope = ciWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const type = typeof sp.type === "string" ? sp.type : "";
  // A state id, or "active" / "eol" for every state of that type.
  const state = typeof sp.state === "string" ? sp.state : "";
  // Phase 373: a site, set by the CMDB dashboard's links.
  const site = ciSiteOf(sp.site);
  const page = pageNumber(sp.page);
  const where: Prisma.CiWhereInput = {
    // Phase 373: the type, state and site as the CMDB dashboard's links read them (ciFilterWhere).
    AND: [scope, q ? { name: { contains: q, mode: "insensitive" } } : {}, ...ciFilterWhere({ type, state, site })],
  };
  const viewsWhere = businessViewWhereFor(user);
  const configsWhere = baselineConfigWhereFor(user);
  const [rows, total, types, perType, states, viewCount, configCount] = await Promise.all([
    db.ci.findMany({
      where,
      orderBy: { name: "asc" },
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: { ciType: { select: { name: true } }, state: true, asset: { select: { id: true, tag: true } }, owner: { select: { name: true } }, _count: { select: { outgoing: true, incoming: true } } },
    }),
    db.ci.count({ where }),
    db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, parentId: true } }),
    db.ci.groupBy({ by: ["ciTypeId"], where: scope, _count: { _all: true } }),
    db.ciState.findMany({ orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, type: true } }),
    viewsWhere ? db.businessView.count({ where: viewsWhere }) : 0,
    configsWhere ? db.baselineConfiguration.count({ where: configsWhere }) : 0,
  ]);
  const counts = new Map(perType.map((r) => [r.ciTypeId, r._count._all]));
  const chosen = types.find((t) => t.id === type);
  const parent = chosen?.parentId ? types.find((t) => t.id === chosen.parentId) : undefined;
  const crumbs: Crumb[] = chosen
    ? [{ label: "CMDB", href: "/cmdb" }, ...(parent ? [{ label: parent.name, href: `/cmdb?type=${encodeURIComponent(parent.id)}` }] : []), { label: chosen.name, href: `/cmdb?type=${encodeURIComponent(chosen.id)}` }]
    : [];
  const all = perType.reduce((n, r) => n + r._count._all, 0);
  const qs = (n: number) => `/cmdb?${new URLSearchParams({ page: String(n), ...(q ? { q } : {}), ...(type ? { type } : {}), ...(state ? { state } : {}), ...(site ? { site } : {}) })}`;
  const siteName = site && site !== "none" ? (await db.site.findUnique({ where: { id: site }, select: { name: true } }))?.name : null;

  return (
    <TreeScreen
      tree={
        <TreePanel
          label="CI types"
          searchLabel="Search CI types"
          phoneSummary="Browse by CI type"
          currentStyle="bold"
          nodes={[
            { key: "all", label: "All CIs", href: "/cmdb", count: all, icon: "all", current: !type },
            { key: "business-views", label: "Business views", href: "/cmdb/business-views", count: viewCount, icon: "network" },
            { key: "baselines", label: "Baseline configurations", href: "/cmdb/baselines", count: configCount, icon: "layers" },
            ...typeNodes(types, counts, type),
          ]}
        />
      }
    >
      <ListScreen
        embedded
        selector={<ViewSelector title={chosen?.name ?? "CMDB"} label="CI views" crumbs={crumbs} />}
        filter={
          <>
            <FilterPanel active={Boolean(state)}>
              <form className="flex flex-wrap items-center gap-2">
                {q ? <input type="hidden" name="q" value={q} /> : null}
                {type ? <input type="hidden" name="type" value={type} /> : null}
                {site ? <input type="hidden" name="site" value={site} /> : null}
                <AutoSubmitSelect name="state" defaultValue={state} aria-label="State" className="h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text">
                  <option value="">All states</option>
                  <option value="active">In service (all active states)</option>
                  <option value="eol">End of life</option>
                  {states.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.type === "END_OF_LIFE" ? `${s.name} (end of life)` : s.name}
                    </option>
                  ))}
                </AutoSubmitSelect>
                <noscript>
                  <button className={listToolButton}>Apply</button>
                </noscript>
              </form>
            </FilterPanel>
            <ToolbarSearch label="Search CIs" value={q} keep={{ type, state, site }} />
            {site ? (
              <FilterChips chips={[{ what: "site", label: `Site: ${site === "none" ? "No site" : (siteName ?? "Removed site")}`, clearHref: cmdbListHref({ type, state }) }]} />
            ) : null}
          </>
        }
        toolbar={can(user, "assets", "create") ? <NewSplitButton href={type ? `/cmdb/new?type=${encodeURIComponent(type)}` : "/cmdb/new"} label="New CI" /> : null}
        paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={qs} />}
      >
        <Table flush head={["Name", "Type", "State", "Asset", "Owner", "Relationships"]} empty={state || q ? "No CIs match." : "No CIs yet."}>
          {rows.map((c) => (
            <tr key={c.id}>
              <Td>
                <Link href={`/cmdb/${c.id}`} className={rowTitleLink}>
                  {c.name}
                </Link>
              </Td>
              <Td>{c.ciType.name}</Td>
              <Td>
                <Badge color={c.state.color ?? "#64748b"}>{c.state.name}</Badge>
              </Td>
              <Td>
                {c.asset ? (
                  <Link href={`/assets/${c.asset.id}`} className="text-indigo-700 hover:underline">
                    {c.asset.tag}
                  </Link>
                ) : (
                  "—"
                )}
              </Td>
              <Td>{c.owner?.name ?? "—"}</Td>
              <Td className="tabular-nums">{c._count.outgoing + c._count.incoming}</Td>
            </tr>
          ))}
        </Table>
      </ListScreen>
    </TreeScreen>
  );
}
