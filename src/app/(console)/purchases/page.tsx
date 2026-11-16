import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { LayoutList, List } from "lucide-react";
import { CustomViewBuilder } from "@/components/custom-view-builder";
import { CustomViewList } from "@/components/custom-view-list";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { ListScreen, ModuleIcon, NewSplitButton, Paging, RecordCell, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { Badge, cx, listToolButton, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { customViewState } from "@/lib/custom-view-page";
import { db } from "@/lib/db";
import { listColumnsFor } from "@/lib/list-columns-store";
import { listRefreshFor } from "@/lib/list-refresh-store";
import { orderFor, pageSizeOf, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { formatMoney, moneyFormatter } from "@/lib/money";
import { PURCHASE_STATUS_LABEL } from "@/lib/purchases/labels";
import { AWAITED_STATUSES, isBillingView, isPurchaseView, PURCHASE_SORTS, PURCHASE_VIEWS, purchaseBillingIds, purchaseViewOrder, purchaseViewWhere, type PurchaseView } from "@/lib/purchases/list";
import { orderTotal, PURCHASE_TRASH_DAYS, purchaseTrashWhereFor, purchaseWhereFor } from "@/lib/purchases/service";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { dayIn } from "@/lib/projects/summary";
import { formatDateTime, viewerTimeZone } from "@/lib/time";
import { saveCustomViewAction } from "../custom-view-actions";
import { bulkPurchaseAction } from "./actions";

/** Phase 192: the bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "purchase-bulk";

const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
/** Orders a billing view looks through at most (each one's total is worked out from its lines). */
const BILLING_CANDIDATES = 5000;

const LINES = { select: { quantity: true, unitPrice: true, taxRate: true } } as const;
/** What each List view column needs loaded (the total needs the lines). */
const COLUMN_INCLUDE: Record<string, Prisma.PurchaseOrderInclude> = {
  requestedBy: { requestedBy: { select: { name: true } } },
  vendor: { vendor: { select: { name: true } } },
  total: { lines: LINES },
  approvedBy: { approvedBy: { select: { name: true } } },
  costCenter: { costCenter: { select: { name: true } } },
  glCode: { glCode: { select: { name: true } } },
  owner: { owner: { select: { name: true } } },
  request: { request: { select: { number: true, kind: true } } },
  site: { site: { select: { name: true } } },
};
const CARD_INCLUDE = { requestedBy: { select: { name: true } }, vendor: { select: { name: true } }, lines: LINES } satisfies Prisma.PurchaseOrderInclude;

export default async function PurchasesPage({ searchParams }: PageProps<"/purchases">) {
  const user = await requireUser();
  const scope = purchaseWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  // A custom view (saved, or applied without saving) is the view: every order the person may see, filtered by its conditions.
  const cvs = await customViewState("purchases", user.id, sp);
  const custom = cvs.active;
  // Phase 192: Delete, and the trash with Restore and Delete for good, go by the delete scope.
  const trashScope = purchaseTrashWhereFor(user);
  const canDelete = Boolean(trashScope);
  const asked: PurchaseView = isPurchaseView(sp.view) ? sp.view : "open";
  const view: PurchaseView = custom ? "all" : asked === "trash" && !canDelete ? "open" : asked;
  const trash = view === "trash";
  const viewKeep: Record<string, string> = custom ? cvs.keep : { view };
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const page = pageNumber(sp.page);
  // The List view (the reference's default) unless the Template view's cards are asked for.
  const cards = sp.layout === "template";
  const size = pageSizeOf(sp.size);
  const sort = sortKeyOf(PURCHASE_SORTS, sp.sort);
  const dir = sortDirOf(sp.dir) ?? "desc";
  const now = new Date();
  const todayStart = new Date(`${dayIn(now, viewerTimeZone())}T00:00:00Z`);

  const num = trailingRecordNumber(q);
  const search: Prisma.PurchaseOrderWhereInput = q
    ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { vendor: { name: { contains: q, mode: "insensitive" } } }, ...(num ? [{ number: num }] : [])] }
    : {};
  const viewWhere = custom ? (cvs.where as Prisma.PurchaseOrderWhereInput) : purchaseViewWhere(view, { now, todayStart });
  // The trash shows the trashed orders within the delete scope; every other view leaves them out.
  let where: Prisma.PurchaseOrderWhereInput = { AND: [trash && trashScope ? trashScope : scope, viewWhere, search] };
  // Invoice received and Payment done go by each order's totals, invoices and payments, as its page reads them.
  if (!custom && isBillingView(view)) {
    const candidates = await db.purchaseOrder.findMany({
      where,
      take: BILLING_CANDIDATES,
      select: {
        id: true,
        discountPercent: true,
        shippingCost: true,
        taxShipping: true,
        salesTaxPercent: true,
        additionalTaxPercent: true,
        costAdjustment: true,
        lines: LINES,
        invoices: { select: { amount: true } },
        payments: { select: { amount: true } },
      },
    });
    where = { AND: [scope, search, { id: { in: purchaseBillingIds(view, candidates) } }] };
  }
  // The trash lists the latest deleted first, unless a column is picked.
  const orderBy = (sort ? orderFor(PURCHASE_SORTS[sort], dir) : trash ? [{ deletedAt: "desc" }, { id: "desc" }] : purchaseViewOrder()) as Prisma.PurchaseOrderOrderByWithRelationInput[];
  const columns = cards ? [] : await listColumnsFor(user.id, "purchases");
  const refreshEvery = await listRefreshFor(user.id, "purchases");
  const include: Prisma.PurchaseOrderInclude = cards ? CARD_INCLUDE : Object.assign({}, ...columns.map((c) => COLUMN_INCLUDE[c.key] ?? {}));
  const canCreate = can(user, "purchases", "create") && !trash;
  const [rows, total, settings, requestSettings, money, templates] = await Promise.all([
    db.purchaseOrder.findMany({ where, orderBy, take: size, skip: (page - 1) * size, include }),
    db.purchaseOrder.count({ where }),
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
  // Phase 192: a checkbox for Delete (and in the trash, Restore and Delete) when the person may delete orders.
  const select = (p: PurchaseRow) =>
    canDelete ? <input type="checkbox" form={FORM} name="ids" value={p.id} aria-label={`Select ${prefix}${p.number}`} className="h-4 w-4 accent-indigo-600" /> : null;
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

  return (
    <ListScreen
      selector={
        <div className="flex items-center gap-1">
          <ViewSelector
            title={custom ? (cvs.saved?.name ?? "Custom view") : PURCHASE_VIEWS[view]}
            label="Purchase views"
            current={custom ? undefined : view}
            views={(Object.keys(PURCHASE_VIEWS) as PurchaseView[])
              .filter((v) => v !== "trash" || canDelete)
              .map((v) => ({ key: v, label: PURCHASE_VIEWS[v], href: `/purchases${qs({ view: v, saved: null, cv: null, page: null })}` }))}
            saved={<CustomViewList module="purchases" views={cvs.views} current={cvs.saved?.id} hrefFor={(id, edit) => `/purchases${qs({ saved: id, cv: null, view: null, page: null, ...(edit ? { edit: "1" } : {}) })}`} />}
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
          {!cards ? <ListColumnsMenu list="purchases" shown={columns} /> : null}
          <TableSettings action="/purchases" sorts={PURCHASE_SORTS} sort={sort} dir={dir} size={size} keep={{ ...viewKeep, q, layout: cards ? "template" : "" }} defaultOrder="The view's order (newest first)" refresh={{ list: "purchases", minutes: refreshEvery }} />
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
      {trash ? <p className="mx-4 mt-3 text-[0.8667rem] text-sd-muted md:mx-6">Purchase orders in the trash will be deleted automatically after {PURCHASE_TRASH_DAYS} days.</p> : null}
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
      ) : null}
      {cards ? (
        <Table flush head={[canDelete ? <SelectAll key="s" name="ids" form={FORM} label="Select all purchase orders" /> : "", "Purchase orders", "Total cost", "Required by", ...(trash ? ["Deleted time"] : [])]} empty={trash ? "No purchase orders in the trash." : "No purchase orders here."}>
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
          flush
          head={[canDelete ? <SelectAll key="s" name="ids" form={FORM} label="Select all purchase orders" /> : "", "PO #", "Name", ...(trash ? ["Deleted time"] : []), ...columns.map((c) => c.label)]}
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
                <Td className="min-w-[14rem]">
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
                  <Td key={col.key} className={cx("whitespace-nowrap", col.key === "total" && "tabular-nums")}>
                    {col.key === "total" ? totalOf(p) : col.key === "requiredBy" ? requiredCell(p) : col.key === "request" && p.request ? formatRef(p.request, requestSettings) : purchaseCell(col.key, p)}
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
  lines?: { quantity: number; unitPrice: { toString(): string }; taxRate: { toString(): string } | null }[];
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
    default: {
      const v = p[key as "vendor"];
      return v?.name ?? dash;
    }
  }
}
