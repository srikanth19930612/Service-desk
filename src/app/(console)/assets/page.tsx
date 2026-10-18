import Link from "next/link";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { ActionForm, FormMessages, SubmitButton } from "@/components/action-form";
import { PrintSelectedLabels } from "@/components/print-selected";
import { SelectAll } from "@/components/select-all";
import { Badge, ButtonLink, PageHeader, Table, Td } from "@/components/ui";
import { UserPicker } from "@/components/user-picker";
import { MAX_BULK } from "@/lib/assets/bulk";
import { groupsWithCounts, groupWhere } from "@/lib/assets/groups";
import { loadAssetOptions } from "@/lib/assets/options";
import { assetWhereFor } from "@/lib/assets/scope";
import { assetTree, isKind, KIND_LABEL, type TreeKind } from "@/lib/assets/tree";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/time";
import { bulkAssetAction } from "./actions";

const VIEWS = {
  all: "All",
  in_store: "In store",
  in_use: "In use",
  loans: "On loan",
  overdue: "Overdue loans",
  warranty: "Warranty ending (60 days)",
  unconfirmed: "Not yet confirmed",
  trash: "Trash",
} as const;
type View = keyof typeof VIEWS;
const PAGE_SIZE = MAX_BULK;

const selectClass = "rounded-md border border-slate-300 bg-white px-2 py-1.5";

export default async function AssetsPage({ searchParams }: PageProps<"/assets">) {
  const user = await requireUser();
  const scope = assetWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "all") as View;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const type = typeof sp.type === "string" ? sp.type : "";
  const kind = isKind(sp.kind) ? sp.kind : null;
  const group = typeof sp.group === "string" ? sp.group : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const now = new Date();

  const byView: Record<View, Prisma.AssetWhereInput> = {
    all: {},
    in_store: { state: { systemKey: "in_store" } },
    in_use: { state: { systemKey: "in_use" } },
    loans: { loans: { some: { returnedAt: null } } },
    overdue: { loans: { some: { returnedAt: null, dueAt: { lt: now } } } },
    warranty: { warrantyExpiry: { gte: now, lte: new Date(now.getTime() + 60 * 86_400_000) } },
    unconfirmed: { acknowledgements: { some: { status: { in: ["PENDING", "REJECTED"] } } } },
    trash: {},
  };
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
    AND: [base, byView[view], search, type ? { product: { productTypeId: type } } : {}, kind ? { product: { productType: { kind } } } : {}, group ? (chosenGroup ? groupWhere(chosenGroup) : { id: "-" }) : {}],
  };
  const canBulk = can(user, "assets", "edit") && view !== "trash";
  const [rows, total, types, tree, options, groups] = await Promise.all([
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
  ]);
  const qs = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams({ view, ...(q ? { q } : {}), ...(type ? { type } : {}), ...(kind ? { kind } : {}), ...(group ? { group } : {}) });
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, String(v));
    }
    return `?${p}`;
  };
  const staticGroups = groups.filter((g) => g.kind === "STATIC");
  const heading = group ? (groups.find((g) => g.id === group)?.name ?? "Assets") : type ? (types.find((t) => t.id === type)?.name ?? "Assets") : kind ? KIND_LABEL[kind] : "Assets";

  const assetTable = (selectable: boolean) => (
    <Table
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
          <Td className="whitespace-nowrap text-slate-500">{a.tag}</Td>
          <Td>
            <Link href={`/assets/${a.id}`} className="font-medium text-indigo-700 hover:underline">
              {a.name}
            </Link>
            {a.loans.length ? (
              <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${a.loans[0].dueAt < now ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>On loan</span>
            ) : null}
          </Td>
          <Td>
            <div>{a.product.name}</div>
            <div className="text-xs text-slate-500">{a.product.productType.name}</div>
          </Td>
          <Td>
            <Badge color={a.state.color}>{a.state.name}</Badge>
          </Td>
          <Td>{a.user?.name ?? "—"}</Td>
          <Td>{a.site?.name ?? "—"}</Td>
          <Td className="whitespace-nowrap text-xs">{a.warrantyExpiry ? formatDateTime(a.warrantyExpiry).split(",")[0] : "—"}</Td>
        </tr>
      ))}
    </Table>
  );

  return (
    <div>
      <PageHeader
        title={heading}
        description="Hardware and other things you own, who has them and where they are."
        actions={
          <>
            <ButtonLink href="/assets/software" variant="secondary">
              Software
            </ButtonLink>
            <ButtonLink href="/cmdb" variant="secondary">
              CMDB
            </ButtonLink>
            {can(user, "assets", "create") ? (
              <>
                <ButtonLink href="/assets/import" variant="secondary">
                  Import
                </ButtonLink>
                <ButtonLink href="/assets/new">New asset</ButtonLink>
              </>
            ) : null}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <AssetTreeNav tree={tree} kind={kind} type={type} groups={groups} group={group} href={(k, t) => `/assets${qs({ kind: k, type: t, group: null, page: 1 })}`} groupHref={(g) => `/assets${qs({ kind: null, type: null, group: g, page: 1 })}`} />
        <div className="min-w-0">
          <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Asset views">
            {(Object.keys(VIEWS) as View[])
              .filter((v) => v !== "trash" || deleteScope)
              .map((v) => (
                <Link
                  key={v}
                  href={`/assets${qs({ view: v, page: 1 })}`}
                  className={`rounded-md px-2.5 py-1 ${v === view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  {VIEWS[v]}
                </Link>
              ))}
          </nav>
          <form className="mb-4 flex flex-wrap gap-2">
            <input type="hidden" name="view" value={view} />
            {kind ? <input type="hidden" name="kind" value={kind} /> : null}
            {group ? <input type="hidden" name="group" value={group} /> : null}
            <input name="q" defaultValue={q} placeholder="Name, tag, serial, host or person" aria-label="Search assets" className="w-full max-w-80 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
            <select name="type" defaultValue={type} aria-label="Product type" className={`${selectClass} text-sm`}>
              <option value="">All types</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">Search</button>
          </form>
          <p className="mb-2 text-sm text-slate-500">
            {total} asset{total === 1 ? "" : "s"}
          </p>
          {canBulk && options && rows.length ? (
            <ActionForm action={bulkAssetAction} hideSubmit hideMessages className="space-y-3">
              <fieldset className="min-w-0 rounded-md border border-slate-200 bg-white p-3">
                <legend className="px-1 text-sm font-medium text-slate-700">Change the selected assets</legend>
                <div className="flex flex-wrap items-end gap-3 text-sm">
                  <label>
                    <span className="mb-1 block text-slate-600">Action</span>
                    <select name="op" className={selectClass}>
                      <option value="assign">Assign to a person</option>
                      <option value="return">Return to store</option>
                      <option value="site">Move to a site</option>
                      <option value="department">Set the department</option>
                      <option value="state">Set the state</option>
                      {staticGroups.length ? <option value="group">Add to a group</option> : null}
                    </select>
                  </label>
                  <div className="min-w-56">
                    <span className="mb-1 block text-slate-600">Person (for assigning)</span>
                    <UserPicker name="bulkUserId" label="Person (for assigning)" />
                  </div>
                  <label>
                    <span className="mb-1 block text-slate-600">Site (for moving)</span>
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
                    <span className="mb-1 block text-slate-600">Department</span>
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
                    <span className="mb-1 block text-slate-600">New state</span>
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
                      <span className="mb-1 block text-slate-600">Group</span>
                      <select name="bulkGroupId" className={selectClass}>
                        {staticGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <SubmitButton label="Apply to selected" />
                  <PrintSelectedLabels />
                </div>
                <p className="mt-2 text-xs text-slate-500">Assigning sends the person one email asking them to confirm everything they received.</p>
              </fieldset>
              <FormMessages />
              {assetTable(true)}
            </ActionForm>
          ) : (
            assetTable(false)
          )}
          {total > PAGE_SIZE ? (
            <div className="mt-4 flex items-center gap-3 text-sm">
              {page > 1 ? (
                <Link href={`/assets${qs({ page: page - 1 })}`} className="text-indigo-700">
                  ← Previous
                </Link>
              ) : null}
              <span>
                Page {page} of {Math.ceil(total / PAGE_SIZE)}
              </span>
              {page * PAGE_SIZE < total ? (
                <Link href={`/assets${qs({ page: page + 1 })}`} className="text-indigo-700">
                  Next →
                </Link>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function AssetTreeNav({
  tree,
  kind,
  type,
  groups,
  group,
  href,
  groupHref,
}: {
  tree: TreeKind[];
  kind: string | null;
  type: string;
  groups: { id: string; name: string; count: number }[];
  group: string;
  href: (kind: string | null, type: string | null) => string;
  groupHref: (group: string) => string;
}) {
  const item = (active: boolean) => `flex justify-between gap-2 rounded px-2 py-1 ${active ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-700 hover:bg-slate-100"}`;
  const all = tree.reduce((n, k) => n + k.count, 0);
  const list = (
    <ul className="space-y-0.5 text-sm">
      <li>
        <Link href={href(null, null)} className={item(!kind && !type && !group)}>
          <span>All assets</span>
          <span className="tabular-nums text-slate-500">{all}</span>
        </Link>
      </li>
      {tree.map((k) => (
        <li key={k.kind}>
          <Link href={href(k.kind, null)} className={item(kind === k.kind && !type)}>
            <span>{k.label}</span>
            <span className="tabular-nums text-slate-500">{k.count}</span>
          </Link>
          {k.types.length ? (
            <ul className="ml-3 border-l border-slate-200 pl-2">
              {k.types.map((t) => (
                <li key={t.id}>
                  <Link href={href(k.kind, t.id)} className={item(type === t.id)}>
                    <span className="truncate">{t.name}</span>
                    <span className="tabular-nums text-slate-500">{t.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </li>
      ))}
      <li className="mt-2 border-t border-slate-200 pt-2">
        <Link href="/assets/groups" className={item(false)}>
          <span>Groups</span>
          <span className="text-xs text-slate-500">manage</span>
        </Link>
        {groups.length ? (
          <ul className="ml-3 border-l border-slate-200 pl-2">
            {groups.map((g) => (
              <li key={g.id}>
                <Link href={groupHref(g.id)} className={item(group === g.id)}>
                  <span className="truncate">{g.name}</span>
                  <span className="tabular-nums text-slate-500">{g.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </li>
      <li>
        <Link href="/assets/audits" className={item(false)}>
          Physical audits
        </Link>
      </li>
      <li>
        <Link href="/assets/consumables" className={item(false)}>
          Consumables
        </Link>
      </li>
      <li>
        <Link href="/assets/replenishment" className={item(false)}>
          Replenishment
        </Link>
      </li>
      <li>
        <Link href="/assets/acknowledgements" className={item(false)}>
          Acknowledgements
        </Link>
      </li>
      <li>
        <Link href="/assets/allocation" className={item(false)}>
          Allocation
        </Link>
      </li>
      <li>
        <Link href="/assets/software" className={item(false)}>
          Software and licences
        </Link>
      </li>
    </ul>
  );
  return (
    <nav aria-label="Asset types">
      <details className="rounded-md border border-slate-200 bg-white p-2 lg:hidden">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Browse by type</summary>
        <div className="mt-2">{list}</div>
      </details>
      <div className="hidden lg:block">{list}</div>
    </nav>
  );
}
