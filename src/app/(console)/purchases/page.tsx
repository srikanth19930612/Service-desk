import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { LayoutList, List } from "lucide-react";
import { CustomViewBuilder } from "@/components/custom-view-builder";
import { CustomViewList } from "@/components/custom-view-list";
import { favouriteMenu } from "@/components/favourite-star";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { ListExport } from "@/components/list-export";
import { ListScreen, ModuleIcon, NewSplitButton, Paging, RecordCell, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { Badge, cx, listToolButton, Table, Td } from "@/components/ui";
import { dayText } from "@/lib/history-values";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { customViewKey } from "@/lib/favourite-views";
import { favouriteStateFor } from "@/lib/favourite-views-store";
import { listColumnsFor } from "@/lib/list-columns-store";
import { listDensityFor, listRefreshFor } from "@/lib/list-refresh-store";
import { pageSizeOf } from "@/lib/list-table";
import { formatMoney, moneyFormatter } from "@/lib/money";
import { PURCHASE_STATUS_LABEL } from "@/lib/purchases/labels";
import { AWAITED_STATUSES, itemNames, PURCHASE_VIEWS, type PurchaseView } from "@/lib/purchases/list";
import { inIdOrder, listSortIds, purchaseListQuery } from "@/lib/purchases/list-query";
import { fieldColumns, fieldOf, fieldText } from "@/lib/list-fields";
import { orderTotal } from "@/lib/purchases/service";
import { trashDays } from "@/lib/retention";
import { pageNumber } from "@/lib/record-number";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { saveCustomViewAction } from "../custom-view-actions";
import { bulkPurchaseAction } from "./actions";

/** Phase 192: the bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "purchase-bulk";

const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
const day = (d: Date | null) => (d ? dayText(d) : null);

// The lines, for the total and (Phase 266) the item-level cost center and GL code; one shape, so the
// columns that need them merge into one include.
const LINES = { select: { quantity: true, unitPrice: true, taxRate: true, costCenter: { select: { name: true } }, glCode: { select: { name: true } } }, orderBy: { sortOrder: "asc" } } as const;
/** What each List view column needs loaded (the total and the item columns need the lines). */
const COLUMN_INCLUDE: Record<string, Prisma.PurchaseOrderInclude> = {
  requestedBy: { requestedBy: { select: { name: true } } },
  vendor: { vendor: { select: { name: true } } },
  total: { lines: LINES },
  // A line "Same as the order" has the order's own.
  itemCostCenter: { lines: LINES, costCenter: { select: { name: true } } },
  itemGlCode: { lines: LINES, glCode: { select: { name: true } } },
  approvedBy: { approvedBy: { select: { name: true } } },
  costCenter: { costCenter: { select: { name: true } } },
  glCode: { glCode: { select: { name: true } } },
  owner: { owner: { select: { name: true } } },
  request: { request: { select: { number: true, kind: true } } },
  site: { site: { select: { name: true } } },
};
const CARD_INCLUDE = { requestedBy: { select: { name: true } }, vendor: { select: { name: true } }, lines: LINES } satisfies Prisma.PurchaseOrderInclude;

/** Phase 511: columns that stay on one line. The others may take two, so the total cost is in sight on a laptop. */
const ONE_LINE = new Set(["total", "status", "request"]);

export default async function PurchasesPage({ searchParams }: PageProps<"/purchases">) {
  const user = await requireUser();
  const sp = await searchParams;
  const now = new Date();
  // Phase 195: the view (or custom view), the search, the billing views, the trash and the sort,
  // read as the Data Export reads them (src/lib/purchases/list-query.ts).
  const list = await purchaseListQuery(user, sp, { now, zone: viewerTimeZone() });
  if (!list) redirect("/forbidden");
  const { cvs, custom, canDelete, view, trash, q, sort, dir, where, orderBy } = list;
  const viewKeep: Record<string, string> = custom ? cvs.keep : { view };
  const page = pageNumber(sp.page);
  // The List view (the reference's default) unless the Template view's cards are asked for.
  const cards = sp.layout === "template";
  const size = pageSizeOf(sp.size);
  // Phase 215: the order's additional fields can be List view columns.
  const fieldCols = fieldColumns(list.fieldDefs);
  const columns = cards ? [] : await listColumnsFor(user.id, "purchases", fieldCols);
  const [refreshEvery, density] = await Promise.all([listRefreshFor(user.id, "purchases"), listDensityFor(user.id, "purchases")]);
  const include: Prisma.PurchaseOrderInclude = cards ? CARD_INCLUDE : Object.assign({}, ...columns.map((c) => COLUMN_INCLUDE[c.key] ?? {}));
  const canCreate = can(user, "purchases", "create") && !trash;
  // Phase 196: a sort worked out per order (vendor, owner, total cost ...) pages through the ids in its order.
  const sortedIds = await listSortIds(list, where);
  const pageIds = sortedIds ? sortedIds.slice((page - 1) * size, page * size) : null;
  const [rows, total, settings, requestSettings, money, templates] = await Promise.all([
    pageIds
      ? db.purchaseOrder.findMany({ where: { id: { in: pageIds } }, include }).then((found) => inIdOrder(pageIds, found))
      : db.purchaseOrder.findMany({ where, orderBy, take: size, skip: (page - 1) * size, include }),
    sortedIds ? sortedIds.length : db.purchaseOrder.count({ where }),
    getSetting("operations"),
    getSetting("requests"),
    moneyFormatter(),
    canCreate ? db.purchaseTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);

  const keep = { ...viewKeep, ...(q ? { q } : {}), ...(cards ? { layout: "template" } : {}), ...(size !== 25 ? { size: String(size) } : {}), ...(sort ? { sort, dir } : {}) };
  const qs = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, String(v));
    }
    return `?${p}`;
  };
  const listKeep = { ...viewKeep, layout: cards ? "template" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" };
  const prefix = settings.purchasePrefix;
  const totalOf = (p: PurchaseRow) => (p.lines ? (p.currency ? formatMoney(orderTotal(p.lines, p), p.currency) : money(orderTotal(p.lines, p))) : "—");
  const lateDays = (p: { requiredBy: Date | null; status: string }) =>
    p.requiredBy && p.requiredBy < now && (AWAITED_STATUSES as readonly string[]).includes(p.status) ? Math.max(1, Math.ceil((now.getTime() - p.requiredBy.getTime()) / 86_400_000)) : 0;
  // Phase 192: a checkbox for Delete (and in the trash, Restore and Delete); Phase 195: for everyone,
  // as the Data Export's "Selected data from the current view" takes the ticked rows.
  const select = (p: PurchaseRow) => <input type="checkbox" form={FORM} name="ids" value={p.id} aria-label={`Select ${prefix}${p.number}`} className="h-4 w-4 accent-indigo-600" />;
  const deletedTime = (p: PurchaseRow) => (p.deletedAt ? formatDateTime(p.deletedAt) : "—");
  const requiredCell = (p: PurchaseRow) => {
    const late = lateDays(p);
    return p.requiredBy ? (
      <>
        {day(p.requiredBy)}
        {late ? <span className="ml-1 text-xs text-red-700">({late} days late)</span> : null}
      </>
    ) : (
      <span className="text-slate-400">—</span>
    );
  };
  // Phase 218: the person's favourite views and the view search in the view menu.
  const viewLinks = (Object.keys(PURCHASE_VIEWS) as PurchaseView[])
    .filter((v) => v !== "trash" || canDelete)
    .map((v) => ({ key: v, label: PURCHASE_VIEWS[v], href: `/purchases${qs({ view: v, saved: null, cv: null, page: null })}` }));
  const cvHref = (id: string, edit?: boolean) => `/purchases${qs({ saved: id, cv: null, view: null, page: null, ...(edit ? { edit: "1" } : {}) })}`;
  const { keys: favKeys, pinned } = await favouriteStateFor(user.id, "purchases");
  const fav = favouriteMenu(
    "purchases",
    favKeys,
    viewLinks,
    cvs.views.map((v) => ({ id: v.id, name: v.name, href: cvHref(v.id) })),
    custom ? (cvs.saved ? customViewKey(cvs.saved.id) : undefined) : view,
    pinned,
  );

  return (
    <ListScreen
      selector={
        <div className="flex items-center gap-1">
          <ViewSelector
            title={custom ? (cvs.saved?.name ?? "Custom view") : PURCHASE_VIEWS[view]}
            label="Purchase views"
            current={custom ? undefined : view}
            views={viewLinks}
            search={fav.search}
            favourites={fav.favourites}
            star={fav.star}
            saved={<CustomViewList module="purchases" views={cvs.views} current={cvs.saved?.id} hrefFor={cvHref} favourites={favKeys} />}
          />
          <CustomViewBuilder
            key={`${JSON.stringify(cvs.keep)}${cvs.editing ? "-edit" : ""}`}
            module="purchases"
            fields={cvs.fields}
            initial={{
              // Editing keeps the name; otherwise the open view's conditions are a start for a new one.
              name: cvs.editing ? (cvs.saved?.name ?? "") : "",
              criteria: cvs.criteria ?? { match: "all", conditions: [] },
              isPublic: cvs.editing ? Boolean(cvs.saved?.isPublic) : true,
            }}
            keep={{ layout: cards ? "template" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" }}
            action={saveCustomViewAction.bind(null, "purchases", cvs.editing ? (cvs.saved?.id ?? null) : null)}
            open={cvs.editing}
            editing={cvs.editing}
          />
          {fav.quickLinks}
        </div>
      }
      right={
        <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={`/purchases${qs({ layout: null, page: null })}`} aria-current={!cards ? "page" : undefined} title="List view" className={layoutLink(!cards)}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List view</span>
          </Link>
          <Link href={`/purchases${qs({ layout: "template", page: null })}`} aria-current={cards ? "page" : undefined} title="Template view" className={layoutLink(cards)}>
            <LayoutList className="h-4 w-4" aria-hidden />
            <span className="sr-only">Template view</span>
          </Link>
        </nav>
      }
      toolbar={
        <>
          <ToolbarSearch label="Search purchase orders" value={q} keep={listKeep} />
          {canCreate ? <NewSplitButton href="/purchases/new" label="New purchase order" templates={templates} templateHref={(id) => `/purchases/new?template=${encodeURIComponent(id)}`} /> : null}
          {canDelete && trash ? (
            <>
              <button type="submit" form={FORM} name="op" value="restore" aria-label="Restore the selected purchase orders" className={listToolButton}>
                Restore
              </button>
              <button type="submit" form={FORM} name="op" value="purge" aria-label="Delete the selected purchase orders for good" className={listToolButton}>
                Delete
              </button>
            </>
          ) : null}
          {canDelete && !trash ? (
            <button type="submit" form={FORM} name="op" value="trash" aria-label="Delete the selected purchase orders" className={listToolButton}>
              Delete
            </button>
          ) : null}
        </>
      }
      paging={<Paging total={total} page={page} size={size} hrefFor={(n) => `/purchases${qs({ page: n })}`} />}
      tools={
        <>
          {/* Phase 195: the reference's Data Export (CSV); not in the trash. */}
          {!trash ? <ListExport href={`/purchases/export?${new URLSearchParams(keep)}`} form={FORM} noun="purchase orders" /> : null}
          {!cards ? <ListColumnsMenu list="purchases" shown={columns} extra={fieldCols} /> : null}
          <TableSettings action="/purchases" sorts={list.sorts} sort={sort} dir={dir} size={size} keep={{ ...viewKeep, q, layout: cards ? "template" : "" }} defaultOrder="The view's order (newest first)" refresh={{ list: "purchases", minutes: refreshEvery }} density={density} />
        </>
      }
    >
      {cvs.missing || cvs.dropped ? (
        <p role="status" className="mx-4 mt-3 rounded-md bg-amber-50 px-3 py-2 text-[0.8667rem] text-amber-900 md:mx-6">
          {cvs.missing
            ? "That view is no longer available: it was deleted, or it is someone else's private view."
            : `${cvs.dropped === 1 ? "One condition of this view no longer applies and is" : `${cvs.dropped} conditions of this view no longer apply and are`} left out.`}
        </p>
      ) : null}
      {trash ? <p className="mx-4 mt-3 text-[0.8667rem] text-sd-muted md:mx-6">Purchase orders in the trash will be deleted automatically after {await trashDays()} days.</p> : null}
      {canDelete ? (
        <BulkForm
          id={FORM}
          action={bulkPurchaseAction}
          confirm={{
            trash: "Are you sure you want to delete the selected purchase orders?",
            restore: "Are you sure you want to restore the selected purchase orders?",
            purge: "Delete the selected purchase orders for good, with their lines, approvals, invoices, payments and notes? Assets received on them stay. This cannot be undone.",
          }}
        />
      ) : (
        // Nothing to submit, but the row checkboxes join it, so Select all ticks them for the export.
        <form id={FORM} aria-hidden="true" className="hidden" />
      )}
      {cards ? (
        <Table flush compact={density === "compact"} head={[<SelectAll key="s" name="ids" form={FORM} label="Select all purchase orders" />, "Purchase orders", "Total cost", "Required by", ...(trash ? ["Deleted time"] : [])]} empty={trash ? "No purchase orders in the trash." : "No purchase orders here."}>
          {rows.map((raw) => {
            const p = raw as unknown as PurchaseRow;
            return (
              <tr key={p.id}>
                <Td className="w-[1%]">{select(p)}</Td>
                {/* From md up, w-full with max-w-0 gives the order the free width and truncates its meta line. */}
                <Td className="w-full md:max-w-0">
                  <RecordCell
                    icon={<ModuleIcon module="purchase" />}
                    reference={`${prefix}${p.number}`}
                    title={p.title}
                    href={trash ? undefined : `/purchases/${p.id}`}
                    meta={[
                      { label: "Status", value: <Badge color={PURCHASE_STATUS_LABEL[p.status].color}>{PURCHASE_STATUS_LABEL[p.status].label}</Badge> },
                      { label: "Vendor", value: p.vendor?.name ?? "-" },
                      { label: "Requested by", value: p.requestedBy?.name ?? "-" },
                      { label: "Created", value: formatDateTime(p.createdAt) },
                    ]}
                  />
                </Td>
                <Td className="w-40 whitespace-nowrap tabular-nums">{totalOf(p)}</Td>
                <Td className="w-48 whitespace-nowrap text-[0.8667rem]">{requiredCell(p)}</Td>
                {trash ? <Td className="w-44 whitespace-nowrap text-[0.8667rem]">{deletedTime(p)}</Td> : null}
              </tr>
            );
          })}
        </Table>
      ) : (
        <Table
          flush compact={density === "compact"}
          head={[<SelectAll key="s" name="ids" form={FORM} label="Select all purchase orders" />, "PO #", "Name", ...(trash ? ["Deleted time"] : []), ...columns.map((c) => c.label)]}
          empty={trash ? "No purchase orders in the trash." : "No purchase orders here."}
        >
          {rows.map((raw) => {
            const p = raw as unknown as PurchaseRow;
            return (
              <tr key={p.id}>
                <Td className="w-[1%]">{select(p)}</Td>
                {/* In the trash the order's page is gone: its number and name are plain text. */}
                <Td className="whitespace-nowrap font-mono text-[0.8125rem] text-sd-ref">
                  {trash ? (
                    `${prefix}${p.number}`
                  ) : (
                    <Link href={`/purchases/${p.id}`} className="hover:text-indigo-700">
                      {prefix}
                      {p.number}
                    </Link>
                  )}
                </Td>
                <Td className="min-w-[11rem]">
                  {trash ? (
                    <span className="font-semibold text-sd-title">{p.title}</span>
                  ) : (
                    <Link href={`/purchases/${p.id}`} className="font-semibold text-sd-title hover:text-indigo-700">
                      {p.title}
                    </Link>
                  )}
                </Td>
                {trash ? <Td className="whitespace-nowrap">{deletedTime(p)}</Td> : null}
                {columns.map((col) => (
                  <Td key={col.key} className={cx(ONE_LINE.has(col.key) ? "whitespace-nowrap" : "min-w-[7.5rem]", col.key === "total" && "tabular-nums")}>
                    {fieldOf(list.fieldDefs, col.key)
                      ? fieldText(fieldOf(list.fieldDefs, col.key)!, p.customFields) || <span className="text-slate-400">—</span>
                      : col.key === "total"
                        ? totalOf(p)
                        : col.key === "requiredBy"
                          ? requiredCell(p)
                          : col.key === "request" && p.request
                            ? formatRef(p.request, requestSettings)
                            : purchaseCell(col.key, p)}
                  </Td>
                ))}
              </tr>
            );
          })}
        </Table>
      )}
    </ListScreen>
  );
}

type Named = { name: string } | null;
type PurchaseRow = {
  id: string;
  customFields: unknown;
  number: number;
  title: string;
  status: keyof typeof PURCHASE_STATUS_LABEL;
  currency: string | null;
  createdAt: Date;
  updatedAt: Date;
  requiredBy: Date | null;
  expectedAt: Date | null;
  orderedAt: Date | null;
  closedAt: Date | null;
  deletedAt: Date | null;
  discountPercent: { toString(): string };
  shippingCost: { toString(): string };
  taxShipping: boolean;
  salesTaxPercent: { toString(): string };
  additionalTaxPercent: { toString(): string };
  costAdjustment: { toString(): string };
  lines?: { quantity: number; unitPrice: { toString(): string }; taxRate: { toString(): string } | null; costCenter?: Named; glCode?: Named }[];
  request?: { number: number; kind: "INCIDENT" | "SERVICE_REQUEST" } | null;
} & Partial<Record<"requestedBy" | "vendor" | "approvedBy" | "costCenter" | "glCode" | "owner" | "site", Named>>;

const dash = <span className="text-slate-400">—</span>;

/** One List view cell (the total, required by and service request are the page's own). */
function purchaseCell(key: string, p: PurchaseRow): ReactNode {
  switch (key) {
    case "status":
      return <Badge color={PURCHASE_STATUS_LABEL[p.status].color}>{PURCHASE_STATUS_LABEL[p.status].label}</Badge>;
    case "created":
      return formatDateTime(p.createdAt);
    case "updated":
      return formatDateTime(p.updatedAt);
    case "expected":
      return day(p.expectedAt) ?? dash;
    case "ordered":
      return p.orderedAt ? formatDateTime(p.orderedAt) : dash;
    case "closed":
      return p.closedAt ? formatDateTime(p.closedAt) : dash;
    case "request":
      return dash;
    // Phase 266: the lines' cost centers or GL codes, each once (a line "Same as the order" has the order's).
    case "itemCostCenter":
    case "itemGlCode": {
      const names = key === "itemCostCenter" ? itemNames(p.lines ?? [], "costCenter", p.costCenter) : itemNames(p.lines ?? [], "glCode", p.glCode);
      return names.length ? names.join(", ") : dash;
    }
    default: {
      const v = p[key as "vendor"];
      return v?.name ?? dash;
    }
  }
}
