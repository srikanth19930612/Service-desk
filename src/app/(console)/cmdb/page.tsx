import { ChevronDown, Settings } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { ConfirmButton } from "@/components/action-form";
import { FilterChips, type FilterChip } from "@/components/filter-chips";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { FilterPanel, ListScreen, listToolButton, menuItem, NewSplitButton, Paging, rowTitleLink, TreeScreen, ViewSelector, type Crumb, type ViewLink } from "@/components/screens";
import { AutoSubmitSelect, BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { TreePanel, type TreeNode } from "@/components/tree-panel";
import { Badge, cx, Table, Td } from "@/components/ui";
import { assetWhereFor } from "@/lib/assets/scope";
import { can, requireUser } from "@/lib/auth/session";
import { typeAndBelow } from "@/lib/cmdb/baseline-diff";
import { baselineConfigWhereFor } from "@/lib/cmdb/baselines";
import { businessViewWhereFor, canManageViews } from "@/lib/cmdb/business-views";
import { CI_SORTS, CI_VIEWS, ciFilterWhere, ciOrderBy, ciOwnerOf, ciSiteOf, ciViewOf, clampText, CMDB_PAGE_SIZE, cmdbHref, hasSubTypes, rolledUpCounts, type CmdbAddress } from "@/lib/cmdb/list-filter";
import { ciWhereFor } from "@/lib/cmdb/service";
import { ciTypeIcon } from "@/lib/cmdb/type-icon";
import { db } from "@/lib/db";
import { listColumnsFor } from "@/lib/list-columns-store";
import { listDensityFor, listRefreshFor } from "@/lib/list-refresh-store";
import { pageSizeOf, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { pageNumber } from "@/lib/record-number";
import { formatDateTime } from "@/lib/time";
import { bulkCiAction, retireCiFromListAction } from "./actions";

/** The bulk form the ticked rows and the two Modify menus belong to. */
const FORM = "ci-bulk";

type CiTypeRow = { id: string; name: string; parentId: string | null };

/**
 * The active CI types as a tree (by parent). Phase 407: a type's row counts its own CIs and those
 * of every type under it, and opens that list (`sub=1`); its icon follows its name. The current
 * type's parents start unfolded.
 */
function typeNodes(types: CiTypeRow[], counts: Map<string, number>, current: string, hrefOf: (id: string) => string): TreeNode[] {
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
      href: hrefOf(t.id),
      count: counts.get(t.id) ?? 0,
      icon: ciTypeIcon(t.name),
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

const CI_INCLUDE = {
  ciType: { select: { name: true } },
  state: true,
  asset: { select: { id: true, tag: true } },
  owner: { select: { name: true } },
  managedBy: { select: { name: true } },
  site: { select: { name: true } },
  _count: { select: { outgoing: true, incoming: true, businessViews: true } },
} satisfies Prisma.CiInclude;
type CiRow = Prisma.CiGetPayload<{ include: typeof CI_INCLUDE }>;

/** One cell of the list, by the column's key (the "cmdb" set of LIST_COLUMN_SETS). */
function ciCell(key: string, c: CiRow): ReactNode {
  switch (key) {
    case "type":
      return c.ciType.name;
    case "state":
      return <Badge color={c.state.color ?? "#64748b"}>{c.state.name}</Badge>;
    case "asset":
      return c.asset ? (
        <Link href={`/assets/${c.asset.id}`} className="text-indigo-700 hover:underline">
          {c.asset.tag}
        </Link>
      ) : (
        "—"
      );
    case "owner":
      return c.owner?.name ?? "—";
    case "managedBy":
      return c.managedBy?.name ?? "—";
    case "site":
      return c.site?.name ?? "—";
    case "relationships":
      return c._count.outgoing + c._count.incoming;
    // A description can be very long: the list shows its start, the CI's page all of it.
    case "description":
      return clampText(c.description) || "—";
    case "created":
      return formatDateTime(c.createdAt);
    case "updated":
      return formatDateTime(c.updatedAt);
    default:
      return "—";
  }
}

const cellClass: Record<string, string> = { relationships: "tabular-nums", description: "min-w-[14rem] max-w-[28rem]", created: "whitespace-nowrap", updated: "whitespace-nowrap" };
const panelSelect = "h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text";
const bulkSelect = "mt-1 block h-[2rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text";

export default async function CmdbPage({ searchParams }: PageProps<"/cmdb">) {
  const user = await requireUser();
  const scope = ciWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const type = typeof sp.type === "string" ? sp.type : "";
  // Phase 407: with the types under the open type (the tree and the breadcrumb ask for it). Without
  // it the type is exact, as the dashboard's links and a baseline's preview count it.
  const sub = Boolean(type) && sp.sub === "1";
  // A state id, or "active" / "eol" for every state of that type.
  const state = typeof sp.state === "string" ? sp.state : "";
  // Phase 373: a site, set by the CMDB dashboard's links.
  const site = ciSiteOf(sp.site);
  // Phase 407: an owner, and the views that are no state (My CIs, Not linked to an asset).
  const owner = ciOwnerOf(sp.owner);
  const view = ciViewOf(sp.view);
  const size = pageSizeOf(sp.size, CMDB_PAGE_SIZE);
  const sort = sortKeyOf(CI_SORTS, sp.sort);
  const dir = sortDirOf(sp.dir) ?? "asc";

  // What the person may do, per record: the boxes, the menus and each row's actions follow these.
  const editScope = ciWhereFor(user, "edit");
  const deleteScope = ciWhereFor(user, "delete");
  const makeViews = canManageViews(user);
  const canCreate = can(user, "assets", "create");
  const canMark = canCreate && Boolean(assetWhereFor(user, "edit"));

  // Every type, active or not: a type's sub-types count whether or not they are still offered.
  const allTypes = await db.ciType.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, parentId: true, isActive: true } });
  const types = allTypes.filter((t) => t.isActive);
  const where: Prisma.CiWhereInput = {
    // Phase 373: the type, state and site as the CMDB dashboard's links read them (ciFilterWhere).
    AND: [
      scope,
      q ? { name: { contains: q, mode: "insensitive" } } : {},
      ...ciFilterWhere({ type, state, site, typeIds: sub ? typeAndBelow(allTypes, type) : undefined, owner, mine: view === "mine" ? user.id : undefined, unlinked: view === "unlinked" }),
    ],
  };
  const viewsWhere = businessViewWhereFor(user);
  const configsWhere = baselineConfigWhereFor(user);
  // A bulk change or a delete can empty the last page: the page before it is shown then.
  const total = await db.ci.count({ where });
  const page = Math.min(pageNumber(sp.page), Math.max(1, Math.ceil(total / size)));
  const [rows, perType, perOwner, perSite, states, viewCount, configCount, columns, refreshEvery, density] = await Promise.all([
    db.ci.findMany({ where, orderBy: ciOrderBy(sort, dir), take: size, skip: (page - 1) * size, include: CI_INCLUDE }),
    db.ci.groupBy({ by: ["ciTypeId"], where: scope, _count: { _all: true } }),
    // The filter offers the owners and sites of the CIs the person may see, and no others.
    db.ci.groupBy({ by: ["ownerId"], where: scope, _count: { _all: true } }),
    db.ci.groupBy({ by: ["siteId"], where: scope, _count: { _all: true } }),
    db.ciState.findMany({ orderBy: [{ type: "asc" }, { sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, type: true, isActive: true } }),
    viewsWhere ? db.businessView.count({ where: viewsWhere }) : 0,
    configsWhere ? db.baselineConfiguration.count({ where: configsWhere }) : 0,
    listColumnsFor(user.id, "cmdb"),
    listRefreshFor(user.id, "cmdb"),
    listDensityFor(user.id, "cmdb"),
  ]);
  const ownerIds = perOwner.map((g) => g.ownerId).filter((id): id is string => Boolean(id));
  const siteIds = perSite.map((g) => g.siteId).filter((id): id is string => Boolean(id));
  const rowIds = rows.map((r) => r.id);
  const [owners, sites, editableRows, deletableRows] = await Promise.all([
    ownerIds.length ? db.user.findMany({ where: { id: { in: ownerIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    siteIds.length ? db.site.findMany({ where: { id: { in: siteIds } }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    // One query per page of rows: which of them the person may edit, and which delete.
    editScope && rowIds.length ? db.ci.findMany({ where: { AND: [editScope, { id: { in: rowIds } }] }, select: { id: true } }) : [],
    deleteScope && rowIds.length ? db.ci.findMany({ where: { AND: [deleteScope, { id: { in: rowIds } }] }, select: { id: true } }) : [],
  ]);
  const editable = new Set(editableRows.map((r) => r.id));
  const deletable = new Set(deletableRows.map((r) => r.id));

  // The tree's counts, inside what the person may see: a type's own CIs and its sub-types'.
  const counts = rolledUpCounts(allTypes, new Map(perType.map((r) => [r.ciTypeId, r._count._all])));
  const typeHref = (id: string) => cmdbHref({ type: id, sub: hasSubTypes(allTypes, id) });
  const chosen = types.find((t) => t.id === type);
  const parent = chosen?.parentId ? types.find((t) => t.id === chosen.parentId) : undefined;
  const crumbs: Crumb[] = chosen ? [{ label: "CMDB", href: "/cmdb" }, ...(parent ? [{ label: parent.name, href: typeHref(parent.id) }] : []), { label: chosen.name, href: typeHref(chosen.id) }] : [];
  const all = perType.reduce((n, r) => n + r._count._all, 0);

  // The address as it is; links change one value and keep the rest. Defaults are never written.
  const here: CmdbAddress = { type, sub, view, state, site, owner, q, sort, dir: sort ? dir : null, size };
  const href = (patch: CmdbAddress) => cmdbHref({ ...here, ...patch });
  const keep = { type, sub: sub ? "1" : "", view, state, site, owner, sort: sort ?? "", dir: sort ? dir : "", size: size !== CMDB_PAGE_SIZE ? String(size) : "" };

  // Phase 407: the views keep the open type. In service and End of life are the state values the
  // dashboard's links already use; the other two have a value of their own.
  const viewLinks: ViewLink[] = [
    { key: "all", label: "All CIs", href: href({ view: "", state: "", q: "" }) },
    { key: "active", label: "In service", href: href({ view: "", state: "active", q: "" }) },
    { key: "eol", label: "End of life", href: href({ view: "", state: "eol", q: "" }) },
    { key: "mine", label: CI_VIEWS.mine, href: href({ view: "mine", state: "", q: "" }) },
    { key: "unlinked", label: CI_VIEWS.unlinked, href: href({ view: "unlinked", state: "", q: "" }) },
  ];
  const currentView = view || (state === "active" ? "active" : state === "eol" ? "eol" : state ? undefined : "all");
  const viewLabel = currentView && currentView !== "all" ? viewLinks.find((v) => v.key === currentView)?.label : undefined;
  const title = viewLabel ? (chosen ? `${viewLabel}: ${chosen.name}` : viewLabel) : (chosen?.name ?? "CMDB");

  const siteName = site && site !== "none" ? (sites.find((s) => s.id === site)?.name ?? (await db.site.findUnique({ where: { id: site }, select: { name: true } }))?.name) : null;
  const chips: FilterChip[] = [
    // The list holds the open type alone (a dashboard link, a baseline's preview): say so, and offer the rest.
    ...(chosen && !sub && hasSubTypes(allTypes, chosen.id) ? [{ what: "exact type", label: `Only ${chosen.name}, without its sub-types`, clearHref: href({ sub: true }) }] : []),
    ...(site ? [{ what: "site", label: `Site: ${site === "none" ? "No site" : (siteName ?? "Removed site")}`, clearHref: href({ site: "" }) }] : []),
    ...(owner ? [{ what: "owner", label: `Owner: ${owner === "none" ? "Nobody" : (owners.find((o) => o.id === owner)?.name ?? "Someone else")}`, clearHref: href({ owner: "" }) }] : []),
  ];

  const anyActions = makeViews || Boolean(editScope) || Boolean(deleteScope);
  const head: ReactNode[] = [
    ...(editScope ? [<SelectAll key="s" name="ids" form={FORM} label="Select all CIs" />] : []),
    ...(anyActions
      ? [
          <span key="a" className="sr-only">
            Actions
          </span>,
        ]
      : []),
    "Name",
    ...columns.map((c) => c.label),
  ];
  const activeStates = states.filter((s) => s.isActive);

  return (
    <TreeScreen
      tree={
        <TreePanel
          label="CI types"
          searchLabel="Search CI types"
          phoneSummary="Browse by CI type"
          currentStyle="bold"
          expandAll
          nodes={[
            { key: "all", label: "All CIs", href: "/cmdb", count: all, icon: "all", current: !type },
            { key: "business-views", label: "Business views", href: "/cmdb/business-views", count: viewCount, icon: "network" },
            { key: "baselines", label: "Baseline configurations", href: "/cmdb/baselines", count: configCount, icon: "layers" },
            ...typeNodes(types, counts, type, typeHref),
          ]}
        />
      }
    >
      <ListScreen
        embedded
        selector={<ViewSelector title={title} label="CI views" views={viewLinks} current={currentView} crumbs={crumbs} />}
        filter={
          <>
            <FilterPanel active={Boolean(state || site || owner)}>
              <form className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {Object.entries({ ...keep, q })
                  .filter(([k, v]) => v && k !== "state" && k !== "site" && k !== "owner")
                  .map(([k, v]) => (
                    <input key={k} type="hidden" name={k} value={v} />
                  ))}
                <div className="flex items-center gap-1.5 text-[0.8rem] text-sd-muted">
                  <label htmlFor="ci-filter-state">State</label>
                  <AutoSubmitSelect id="ci-filter-state" name="state" defaultValue={state} className={panelSelect}>
                    <option value="">All states</option>
                    <option value="active">In service (all active states)</option>
                    <option value="eol">End of life</option>
                    {states.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.type === "END_OF_LIFE" ? `${s.name} (end of life)` : s.name}
                      </option>
                    ))}
                  </AutoSubmitSelect>
                </div>
                <div className="flex items-center gap-1.5 text-[0.8rem] text-sd-muted">
                  <label htmlFor="ci-filter-site">Site</label>
                  <AutoSubmitSelect id="ci-filter-site" name="site" defaultValue={site} className={panelSelect}>
                    <option value="">All sites</option>
                    <option value="none">No site</option>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                    {site && site !== "none" && !sites.some((s) => s.id === site) ? <option value={site}>{siteName ?? "Removed site"}</option> : null}
                  </AutoSubmitSelect>
                </div>
                <div className="flex items-center gap-1.5 text-[0.8rem] text-sd-muted">
                  <label htmlFor="ci-filter-owner">Owner</label>
                  <AutoSubmitSelect id="ci-filter-owner" name="owner" defaultValue={owner} className={panelSelect}>
                    <option value="">All owners</option>
                    <option value="none">Nobody</option>
                    {owners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                    {owner && owner !== "none" && !owners.some((o) => o.id === owner) ? <option value={owner}>Someone else</option> : null}
                  </AutoSubmitSelect>
                </div>
                <noscript>
                  <button className={listToolButton}>Apply</button>
                </noscript>
              </form>
            </FilterPanel>
            <ToolbarSearch label="Search CIs" value={q} keep={keep} />
            <FilterChips chips={chips} />
          </>
        }
        toolbar={
          <>
            {canCreate ? <NewSplitButton href={type ? `/cmdb/new?type=${encodeURIComponent(type)}` : "/cmdb/new"} label="New CI" /> : null}
            {/* Phase 407: the two changes for the ticked rows, for people who may edit CIs. */}
            {editScope ? (
              <>
                <details data-menu="ci-bulk-type" className="relative">
                  <summary className={cx(listToolButton, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                    Modify CI type
                    <ChevronDown className="h-3 w-3" aria-hidden />
                  </summary>
                  <div className="absolute left-0 top-full z-30 mt-1 w-72 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
                    <div className="text-[0.8rem] text-sd-muted">
                      <label htmlFor="ci-bulk-type-id">New CI type</label>
                      <select id="ci-bulk-type-id" form={FORM} name="bulkTypeId" defaultValue="" className={bulkSelect}>
                        <option value="">— Choose —</option>
                        {types.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="text-[0.75rem] text-sd-muted">The ticked CIs keep the values of their additional fields.</p>
                    <button type="submit" form={FORM} name="op" value="type" className={listToolButton}>
                      Change the CI type
                    </button>
                  </div>
                </details>
                <details data-menu="ci-bulk-state" className="relative">
                  <summary className={cx(listToolButton, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
                    Modify state
                    <ChevronDown className="h-3 w-3" aria-hidden />
                  </summary>
                  <div className="absolute left-0 top-full z-30 mt-1 w-72 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
                    <div className="text-[0.8rem] text-sd-muted">
                      <label htmlFor="ci-bulk-state-id">New state</label>
                      <select id="ci-bulk-state-id" form={FORM} name="bulkStateId" defaultValue="" className={bulkSelect}>
                        <option value="">— Choose —</option>
                        {activeStates.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.type === "END_OF_LIFE" ? `${s.name} (end of life)` : s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button type="submit" form={FORM} name="op" value="state" className={listToolButton}>
                      Change the state
                    </button>
                  </div>
                </details>
              </>
            ) : null}
            {canMark ? (
              <Link href={type ? `/cmdb/mark-as-cis?type=${encodeURIComponent(type)}` : "/cmdb/mark-as-cis"} className={listToolButton}>
                Mark as CIs
              </Link>
            ) : null}
          </>
        }
        paging={<Paging total={total} page={page} size={size} hrefFor={(n) => href({ page: n })} />}
        tools={
          <>
            <ListColumnsMenu list="cmdb" shown={columns} />
            <TableSettings
              action="/cmdb"
              sorts={CI_SORTS}
              sort={sort}
              dir={dir}
              size={size}
              keep={{ type, sub: sub ? "1" : "", view, state, site, owner, q }}
              defaultOrder="By name (A to Z)"
              defaultSize={CMDB_PAGE_SIZE}
              refresh={{ list: "cmdb", minutes: refreshEvery }}
              density={density}
            />
          </>
        }
      >
        {editScope ? <BulkForm id={FORM} action={bulkCiAction} /> : null}
        <Table flush compact={density === "compact"} head={head} empty={state || q || owner || view ? "No CIs match." : "No CIs yet."}>
          {rows.map((c) => {
            const views = c._count.businessViews;
            const canEdit = editable.has(c.id);
            const canDelete = deletable.has(c.id);
            return (
              <tr key={c.id}>
                {editScope ? (
                  <Td className="w-[1%]">{canEdit ? <input type="checkbox" form={FORM} name="ids" value={c.id} aria-label={`Select ${c.name}`} className="h-4 w-4 accent-indigo-600" /> : null}</Td>
                ) : null}
                {anyActions ? (
                  <Td className="w-[1%]">
                    {canEdit || canDelete || makeViews ? (
                      <details data-menu="row-actions" className="relative">
                        <summary
                          aria-label={`Actions for ${c.name}`}
                          title="Actions"
                          className="flex h-6 w-6 cursor-pointer list-none items-center justify-center rounded text-slate-500 hover:bg-slate-100 [&::-webkit-details-marker]:hidden"
                        >
                          <Settings className="h-4 w-4" aria-hidden />
                        </summary>
                        {/* In the row's flow: the table scrolls sideways, which would clip a floating menu. */}
                        <div className="mt-1 w-44 rounded border border-sd-border bg-white py-1 shadow-sm">
                          {canEdit ? (
                            <Link href={`/cmdb/${c.id}/edit`} className={menuItem}>
                              Edit
                            </Link>
                          ) : null}
                          {makeViews ? (
                            <Link href={`/cmdb/business-views/new?ci=${c.id}`} className={menuItem}>
                              New business view
                            </Link>
                          ) : null}
                          {canDelete ? (
                            // Its own action, bound to this CI alone: the ticked rows have no part in it.
                            <ConfirmButton
                              action={retireCiFromListAction.bind(null, c.id)}
                              label="Delete"
                              variant="menu"
                              ariaLabel={`Delete ${c.name}`}
                              confirm={
                                views
                                  ? `Delete this CI and hide its relationships? ${views === 1 ? "The business view built on it is" : `The ${views} business views built on it are`} deleted too.`
                                  : "Delete this CI and hide its relationships?"
                              }
                            />
                          ) : null}
                        </div>
                      </details>
                    ) : null}
                  </Td>
                ) : null}
                <Td>
                  <Link href={`/cmdb/${c.id}`} className={rowTitleLink}>
                    {c.name}
                  </Link>
                </Td>
                {columns.map((col) => (
                  <Td key={col.key} className={cellClass[col.key]}>
                    {ciCell(col.key, c)}
                  </Td>
                ))}
              </tr>
            );
          })}
        </Table>
      </ListScreen>
    </TreeScreen>
  );
}
