import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ActionForm, FormMessages, SubmitButton } from "@/components/action-form";
import { PrintSelectedLabels } from "@/components/print-selected";
import { FilterPanel, ListScreen, ListToolbar, listToolButton, NewSplitButton, Paging, rowTitleLink, TreeScreen, ViewSelector, type Crumb } from "@/components/screens";
import { AutoSubmitSelect, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TreePanel } from "@/components/tree-panel";
import { Badge, cx, Table, Td } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { MAX_BULK } from "@/lib/assets/bulk";
import { groupsWithCounts, groupWhere } from "@/lib/assets/groups";
import { loadAssetOptions } from "@/lib/assets/options";
import { ASSET_VIEWS, assetFilterWhere, parseAssetListParams, type AssetView } from "@/lib/assets/list-filter";
import { assetWhereFor } from "@/lib/assets/scope";
import { assetTree, assetTreeNodes, KIND_LABEL } from "@/lib/assets/tree";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { bulkAssetAction } from "./actions";
import { pageNumber } from "@/lib/record-number";

const VIEWS = ASSET_VIEWS;
type View = AssetView;
const PAGE_SIZE = MAX_BULK;

const selectClass = "h-[2rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text";
const fieldLabel = "mb-1 block text-[0.8667rem] text-sd-muted";

export default async function AssetsPage({ searchParams }: PageProps<"/assets">) {
  const user = await requireUser();
  const scope = assetWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  // Phase 367: the views and filters are shared with the Assets dashboard (site and state are new).
  const params = parseAssetListParams(sp);
  const { view, type, kind, site, state } = params;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const group = typeof sp.group === "string" ? sp.group : "";
  const page = pageNumber(sp.page);
  const now = new Date();

  const deleteScope = assetWhereFor(user, "delete");
  const base: Prisma.AssetWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const search: Prisma.AssetWhereInput = q
    ? {
        OR: [
          { name: { contains: q, mode: "insensitive" } },
          { tag: { contains: q, mode: "insensitive" } },
          { serialNumber: { contains: q, mode: "insensitive" } },
          { hostname: { contains: q, mode: "insensitive" } },
          { user: { name: { contains: q, mode: "insensitive" } } },
        ],
      }
    : {};
  // A dynamic group filters by its conditions; a static one by its members.
  const chosenGroup = group ? await db.assetGroup.findUnique({ where: { id: group }, select: { id: true, kind: true, criteria: true } }) : null;
  const where: Prisma.AssetWhereInput = {
    AND: [base, assetFilterWhere(params, now), search, group ? (chosenGroup ? groupWhere(chosenGroup) : { id: "-" }) : {}],
  };
  const canBulk = can(user, "assets", "edit") && view !== "trash";
  const canCreate = can(user, "assets", "create");
  const [rows, total, types, tree, options, groups, sites, states] = await Promise.all([
    db.asset.findMany({
      where,
      orderBy: [{ tag: "asc" }],
      take: PAGE_SIZE,
      skip: (page - 1) * PAGE_SIZE,
      include: {
        product: { include: { productType: { select: { name: true } } } },
        state: true,
        user: { select: { name: true } },
        site: { select: { name: true } },
        loans: { where: { returnedAt: null }, select: { dueAt: true } },
      },
    }),
    db.asset.count({ where }),
    db.productType.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    assetTree(user),
    canBulk ? loadAssetOptions() : null,
    groupsWithCounts(user),
    db.site.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.assetState.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }),
  ]);
  const qs = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams({ view, ...(q ? { q } : {}), ...(type ? { type } : {}), ...(kind ? { kind } : {}), ...(group ? { group } : {}), ...(site ? { site } : {}), ...(state ? { state } : {}) });
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, String(v));
    }
    return `?${p}`;
  };
  const staticGroups = groups.filter((g) => g.kind === "STATIC");
  // Phase 407: "Add to the CMDB" in the bulk menu makes CIs, so it shows only with the right to add them.
  const ciTypes = canBulk && canCreate ? await db.ciType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [];
  const typeName = types.find((t) => t.id === type)?.name;
  const groupName = groups.find((g) => g.id === group)?.name;
  const heading = group ? (groupName ?? "Assets") : type ? (typeName ?? "Assets") : kind ? KIND_LABEL[kind] : "Assets";
  // A type chosen in the filter arrives without its kind; the tree and the breadcrumb still show where it sits.
  const treeKind = kind ?? (type ? (tree.find((k) => k.types.some((t) => t.id === type))?.kind ?? null) : null);

  const crumbs: Crumb[] = [];
  if (treeKind || type || group) {
    crumbs.push({ label: "All assets", href: "/assets" });
    if (treeKind) crumbs.push({ label: KIND_LABEL[treeKind], href: `/assets?kind=${treeKind}` });
    if (type && typeName) crumbs.push({ label: typeName, href: `/assets?${new URLSearchParams({ ...(treeKind ? { kind: treeKind } : {}), type })}` });
    else if (group && groupName) crumbs.push({ label: groupName, href: `/assets?group=${encodeURIComponent(group)}` });
  }

  const paging = <Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/assets${qs({ page: n })}`} />;
  const newAndImport = canCreate ? (
    <>
      <NewSplitButton href="/assets/new" label="New asset" />
      <Link href="/assets/import" className={listToolButton}>
        Import from CSV
      </Link>
    </>
  ) : null;

  const assetTable = (selectable: boolean) => (
    <Table
      flush
      head={[...(selectable ? [<SelectAll key="all" name="ids" label="Select all assets on this page" />] : []), "Tag", "Name", "Product", "State", "Assigned to", "Site", "Warranty"]}
      empty="No assets here."
    >
      {rows.map((a) => (
        <tr key={a.id}>
          {selectable ? (
            <Td>
              <input type="checkbox" name="ids" value={a.id} aria-label={`Select ${a.tag}`} />
            </Td>
          ) : null}
          <Td className="whitespace-nowrap text-sd-label">{a.tag}</Td>
          <Td>
            <Link href={`/assets/${a.id}`} className={rowTitleLink}>
              {a.name}
            </Link>
            {a.loans.length ? (
              <span className={cx("ml-2 rounded px-1.5 py-0.5 text-xs", a.loans[0].dueAt < now ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800")}>On loan</span>
            ) : null}
          </Td>
          <Td>
            <div>{a.product.name}</div>
            <div className="text-[0.8rem] text-sd-muted">{a.product.productType.name}</div>
          </Td>
          <Td>
            <Badge color={a.state.color}>{a.state.name}</Badge>
          </Td>
          <Td>{a.user?.name ?? "—"}</Td>
          <Td>{a.site?.name ?? "—"}</Td>
          <Td className="whitespace-nowrap text-[0.8rem]">{a.warrantyExpiry ? formatDateTime(a.warrantyExpiry).split(",")[0] : "—"}</Td>
        </tr>
      ))}
    </Table>
  );

  return (
    <TreeScreen
      tree={
        <TreePanel
          label="Asset types"
          searchLabel="Search the asset tree"
          phoneSummary="Browse by type"
          currentStyle="bold"
          nodes={assetTreeNodes({
            tree,
            groups,
            kind: treeKind,
            type,
            group,
            href: (k, t) => `/assets${qs({ kind: k, type: t, group: null, page: 1 })}`,
            groupHref: (g) => `/assets${qs({ kind: null, type: null, group: g, page: 1 })}`,
          })}
        />
      }
    >
      <ListScreen
        embedded
        selector={
          <ViewSelector
            title={heading}
            label="Asset views"
            current={view}
            crumbs={crumbs}
            views={(Object.keys(VIEWS) as View[]).filter((v) => v !== "trash" || deleteScope).map((v) => ({ key: v, label: VIEWS[v], href: `/assets${qs({ view: v, page: 1 })}` }))}
          />
        }
        filter={
          <>
            <FilterPanel active={Boolean(type || site || state)}>
              <form className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="view" value={view} />
                {q ? <input type="hidden" name="q" value={q} /> : null}
                {kind ? <input type="hidden" name="kind" value={kind} /> : null}
                {group ? <input type="hidden" name="group" value={group} /> : null}
                <AutoSubmitSelect name="site" defaultValue={site} aria-label="Site" className="h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text">
                  <option value="">All sites</option>
                  <option value="none">No site</option>
                  {sites.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </AutoSubmitSelect>
                <AutoSubmitSelect name="state" defaultValue={state} aria-label="State" className="h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text">
                  <option value="">All states</option>
                  {states.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </AutoSubmitSelect>
                <AutoSubmitSelect name="type" defaultValue={type} aria-label="Product type" className="h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text">
                  <option value="">All types</option>
                  {types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </AutoSubmitSelect>
                <noscript>
                  <button className={listToolButton}>Apply</button>
                </noscript>
              </form>
            </FilterPanel>
            <ToolbarSearch label="Search assets" value={q} keep={{ view, kind: kind ?? "", type, group, site, state }} />
          </>
        }
      >
        {canBulk && options && rows.length ? (
          <ActionForm action={bulkAssetAction} hideSubmit hideMessages className="min-w-0">
            <ListToolbar paging={paging}>
              {canCreate ? <NewSplitButton href="/assets/new" label="New asset" /> : null}
              <details data-menu="bulk" className="relative">
                <summary className={cx(listToolButton, "cursor-pointer list-none")}>
                  Actions
                  <ChevronDown className="h-3 w-3" aria-hidden />
                </summary>
                <div className="absolute left-0 top-full z-30 mt-1 w-[min(40rem,calc(100vw-2rem))] rounded-md border border-sd-border bg-white p-3 shadow-lg">
                  <div className="mb-2 text-[0.8667rem] font-semibold text-sd-title">Change the selected assets</div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label>
                      <span className={fieldLabel}>Action</span>
                      <select name="op" className={selectClass}>
                        <option value="assign">Assign to a person</option>
                        <option value="return">Return to store</option>
                        <option value="site">Move to a site</option>
                        <option value="department">Set the department</option>
                        <option value="state">Set the state</option>
                        {staticGroups.length ? <option value="group">Add to a group</option> : null}
                        {ciTypes.length ? <option value="cmdb">Add to the CMDB</option> : null}
                      </select>
                    </label>
                    <div className="min-w-0">
                      <span className={fieldLabel}>Person (for assigning)</span>
                      <UserPicker name="bulkUserId" label="Person (for assigning)" />
                    </div>
                    <label>
                      <span className={fieldLabel}>Site (for moving)</span>
                      <select name="bulkSiteId" className={selectClass}>
                        <option value="">— No site —</option>
                        {options.site.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className={fieldLabel}>Department</span>
                      <select name="bulkDepartmentId" className={selectClass}>
                        <option value="">— No department —</option>
                        {options.department.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span className={fieldLabel}>New state</span>
                      <select name="bulkStateId" className={selectClass}>
                        {options.state.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    {staticGroups.length ? (
                      <label>
                        <span className={fieldLabel}>Group</span>
                        <select name="bulkGroupId" className={selectClass}>
                          {staticGroups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                    {ciTypes.length ? (
                      <label>
                        <span className={fieldLabel}>CI type (for the CMDB)</span>
                        <select name="bulkCiTypeId" className={selectClass}>
                          {ciTypes.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : null}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <SubmitButton label="Apply to selected" />
                    <p className="text-[0.8rem] text-sd-muted">Assigning sends the person one email asking them to confirm everything they received.</p>
                  </div>
                </div>
              </details>
              <PrintSelectedLabels className={listToolButton} />
              {canCreate ? (
                <Link href="/assets/import" className={listToolButton}>
                  Import from CSV
                </Link>
              ) : null}
            </ListToolbar>
            {/* Outside the panel, so the result still shows after the fields remount. */}
            <div className="px-4 pb-2 empty:hidden md:px-6">
              <FormMessages />
            </div>
            {assetTable(true)}
          </ActionForm>
        ) : (
          <>
            <ListToolbar paging={paging}>{newAndImport}</ListToolbar>
            {assetTable(false)}
          </>
        )}
      </ListScreen>
    </TreeScreen>
  );
}
