import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { Columns2, Columns3, Download, LayoutGrid, List, PanelRight, SquareKanban } from "lucide-react";
import { FilterPanel, ListScreen, Paging, toolButton, ViewSelector } from "@/components/screens";
import { ButtonLink, Input } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadRequestOptions } from "@/lib/requests/options";
import { LIST_COLUMNS, listQuery, parseColumns } from "@/lib/requests/list-columns";
import { buildListWhere, isOverdueNow, LIST_INCLUDE, maintenanceRequestIds, parseListParams, SORTS, updatedByMeIds, VIEWS } from "@/lib/requests/queries";
import { listSavedViews, viewHref } from "@/lib/saved-views";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { RequestBoard } from "./request-board";
import { RequestCards } from "./request-cards";
import { RequestPreview } from "./request-preview";
import { RequestTemplateView } from "./request-template-view";
import { RequestTable, type RequestRow } from "./request-table";
import { deleteViewAction, saveViewAction } from "./view-actions";


export default async function RequestsPage({ searchParams }: PageProps<"/requests">) {
  const user = await requireUser();
  const sp = await searchParams;
  const p = parseListParams(sp);
  const cols = parseColumns(sp.col);
  const qs = (patch: Parameters<typeof listQuery>[1] = {}) => listQuery(p, patch, cols);
  // Two views come from the history table, so their ids are looked up first.
  const extra = p.view === "updated_by_me" ? { updatedIds: await updatedByMeIds(user.id) } : p.view === "from_maintenance" ? { maintenanceIds: await maintenanceRequestIds() } : {};
  const where = buildListWhere(user, p, new Date(), extra);
  if (!where) redirect("/forbidden");
  // The trash has no board: moving deleted requests between statuses means nothing.
  const board = p.layout === "board" && p.view !== "trash";
  const byTemplate = p.layout === "templates" && p.view !== "trash";
  const card = p.layout === "card" && p.view !== "trash";
  const split = p.layout === "split" && p.view !== "trash";

  const serviceCategories = (await db.serviceCategory.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } })).map((c) => ({ value: c.id, label: c.name }));
  const [settings, options, views, total, requests] = await Promise.all([
    getSetting("requests"),
    loadRequestOptions(),
    listSavedViews(user.id),
    db.request.count({ where }),
    board || byTemplate
      ? []
      : db.request.findMany({
      where,
      include: { ...LIST_INCLUDE, site: { select: { name: true, timeZone: true } }, category: { select: { name: true } } },
      orderBy: [SORTS[p.sort].orderBy, { number: "desc" }],
      skip: (p.page - 1) * p.size,
      take: p.size,
    }),
  ]);
  const now = new Date();
  const rows: RequestRow[] = requests.map((r) => ({
    id: r.id,
    number: r.number,
    ref: formatRef(r, settings),
    subject: r.subject,
    requester: r.requester.name,
    technician: r.technician?.name ?? null,
    group: r.group?.name ?? null,
    status: r.status,
    priority: r.priority,
    dueBy: r.resolutionDueAt ? formatDateTime(r.resolutionDueAt, r.site?.timeZone) : null,
    overdue: isOverdueNow(r, now),
    paused: Boolean(r.slaPausedAt) && r.status.statusType !== "COMPLETED",
    created: formatDateTime(r.createdAt, r.site?.timeZone),
    category: r.category?.name ?? null,
    site: r.site?.name ?? null,
    lastActivity: formatDateTime(r.lastActivityAt, r.site?.timeZone),
    quickViewHref: `/requests${qs({ layout: "split", open: r.number })}`,
  }));
  const shown = LIST_COLUMNS.filter((c) => cols.includes(c.key));
  const currentQuery = qs({ page: 1 });
  const hiddenFor = (query: string, skip: string[] = []) =>
    [...new URLSearchParams(query.replace(/^\?/, "")).entries()]
      .filter(([k]) => !skip.includes(k))
      .map(([k, v], i) => <input key={`${k}-${i}`} type="hidden" name={k} value={v} />);
  const pages = Math.max(1, Math.ceil(total / p.size));
  const control = "h-[30px] rounded border border-sd-input bg-white px-2 text-[13px]";
  const filterSelect = (name: string, value: string, label: string, opts: { value: string; label: string }[], extra?: { value: string; label: string }) => (
    <select name={name} defaultValue={value} aria-label={label} className={control}>
      <option value="">{label}: any</option>
      {extra ? <option value={extra.value}>{extra.label}</option> : null}
      {opts.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  // The Filter button's panel: search, the field filters and the sort. Open when one is applied.
  const filters = (
    <>
      <FilterPanel active={Boolean(p.q || p.statusId || p.priorityId || p.groupId || p.technicianId || p.serviceCategoryId || p.kind)}>
        <form className="flex flex-wrap items-center gap-2">
          {p.view !== "open" ? <input type="hidden" name="view" value={p.view} /> : null}
          {p.layout !== "list" ? <input type="hidden" name="layout" value={p.layout} /> : null}
          {split && p.open ? <input type="hidden" name="open" value={String(p.open)} /> : null}
          {p.templateId ? <input type="hidden" name="template" value={p.templateId} /> : null}
          {hiddenFor(currentQuery).filter((el) => el.props.name === "col")}
          <input name="q" defaultValue={p.q} placeholder="Search subject, requester or number" aria-label="Search requests" className={`${control} w-72 px-3`} />
          {filterSelect("status", p.statusId, "Status", options.status)}
          {filterSelect("priority", p.priorityId, "Priority", options.priority)}
          {filterSelect("group", p.groupId, "Group", options.group, { value: "none", label: "No group" })}
          {filterSelect("technician", p.technicianId, "Technician", options.technician, { value: "none", label: "Unassigned" })}
          {filterSelect("service", p.serviceCategoryId, "Service category", serviceCategories)}
          {filterSelect("kind", p.kind, "Kind", [
            { value: "INCIDENT", label: "Incidents" },
            { value: "SERVICE_REQUEST", label: "Service requests" },
          ])}
          <select name="sort" defaultValue={p.sort} aria-label="Sort" className={control}>
            {(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((s) => (
              <option key={s} value={s}>
                {SORTS[s].label}
              </option>
            ))}
          </select>
          <button className={toolButton}>Apply</button>
          <Link href={`/requests${qs({ q: "", statusId: "", priorityId: "", groupId: "", technicianId: "", serviceCategoryId: "", kind: "", page: 1 })}`} className="px-2 text-[13px] text-sd-muted hover:underline">
            Clear
          </Link>
        </form>
      </FilterPanel>
      {p.templateId ? (
        <Link href={`/requests${qs({ templateId: "", page: 1 })}`} className="inline-flex h-[30px] items-center rounded-full border border-indigo-300 bg-indigo-50 px-3 text-[12px] text-indigo-800 hover:bg-indigo-100" aria-label="Clear the template filter">
          Template: {p.templateId === "none" ? "No template" : (options.template.find((t) => t.value === p.templateId)?.label ?? "Removed template")} ×
        </Link>
      ) : null}
    </>
  );

  return (
    <ListScreen
      selector={
        <>
          <ViewSelector
            title={VIEWS[p.view]}
            count={`${total} request${total === 1 ? "" : "s"}`}
            label="Request views"
            current={p.view}
            views={(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => ({ key: v, label: VIEWS[v], href: `/requests${qs({ view: v, page: 1, open: null })}` }))}
          />
          {views.length ? (
            <nav className="flex flex-wrap items-center gap-2 text-[13px]" aria-label="My views">
              <span className="text-sd-muted">My views:</span>
              {views.map((v) => (
                <span key={v.id} className="inline-flex items-center gap-1 rounded border border-sd-input bg-white pl-2.5 pr-0.5">
                  <Link href={viewHref(v)} className="text-slate-700 hover:text-indigo-700">
                    {v.name}
                  </Link>
                  <ConfirmButton action={deleteViewAction.bind(null, v.id)} label="×" variant="ghost" confirm={`Remove the view "${v.name}"?`} ariaLabel={`Remove view ${v.name}`} />
                </span>
              ))}
            </nav>
          ) : null}
        </>
      }
      right={
        <>
          {p.view !== "trash" ? (
            <nav aria-label="Layout" className="inline-flex h-[30px] overflow-hidden rounded border border-sd-input bg-white">
              <Link href={`/requests${qs({ layout: "list", page: 1 })}`} aria-current={p.layout === "list" ? "page" : undefined} title="List view" className={`flex items-center gap-1 px-2.5 ${p.layout === "list" ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50"}`}>
                <List className="h-4 w-4" aria-hidden />
                <span className="sr-only">List</span>
              </Link>
              <Link href={`/requests${qs({ layout: "board", page: 1 })}`} aria-current={board ? "page" : undefined} title="Board view" className={`flex items-center gap-1 border-l border-sd-input px-2.5 ${board ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50"}`}>
                <SquareKanban className="h-4 w-4" aria-hidden />
                <span className="sr-only">Board</span>
              </Link>
              <Link href={`/requests${qs({ layout: "card", page: 1 })}`} aria-current={card ? "page" : undefined} title="Card view" className={`flex items-center gap-1 border-l border-sd-input px-2.5 ${card ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50"}`}>
                <LayoutGrid className="h-4 w-4" aria-hidden />
                <span className="sr-only">Card</span>
              </Link>
              <Link href={`/requests${qs({ layout: "split", page: 1 })}`} aria-current={split ? "page" : undefined} title="Split view" className={`flex items-center gap-1 border-l border-sd-input px-2.5 ${split ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50"}`}>
                <PanelRight className="h-4 w-4" aria-hidden />
                <span className="sr-only">Split</span>
              </Link>
              <Link href={`/requests${qs({ layout: "templates", page: 1 })}`} aria-current={byTemplate ? "page" : undefined} title="By template" className={`flex items-center gap-1 border-l border-sd-input px-2.5 ${byTemplate ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50"}`}>
                <Columns2 className="h-4 w-4" aria-hidden />
                <span className="sr-only">By template</span>
              </Link>
            </nav>
          ) : null}
          {board || byTemplate || card || split ? null : (
            <details className="relative">
              <summary className={`${toolButton} cursor-pointer list-none`}>
                <Columns3 className="h-4 w-4" aria-hidden />
                Columns
              </summary>
              <form className="absolute right-0 z-20 mt-1 w-56 space-y-1 rounded-md border border-sd-border bg-white p-3 text-[13px] shadow-lg">
                {hiddenFor(currentQuery, ["col"])}
                {LIST_COLUMNS.map((c) => (
                  <label key={c.key} className="flex items-center gap-2">
                    <input type="checkbox" name="col" value={c.key} defaultChecked={cols.includes(c.key)} />
                    {c.label}
                  </label>
                ))}
                <button className={`${toolButton} mt-2`}>Show columns</button>
              </form>
            </details>
          )}
          <details className="relative">
            <summary className={`${toolButton} cursor-pointer list-none`}>Save this view</summary>
            <div className="absolute right-0 z-20 mt-1 w-[min(18rem,calc(100vw-2rem))] rounded-md border border-sd-border bg-white p-3 shadow-lg">
              <ActionForm action={saveViewAction} submitLabel="Save view" className="space-y-2">
                <input type="hidden" name="query" value={currentQuery} />
                <label className="block text-sm">
                  <span className="mb-1 block font-medium text-slate-700">View name</span>
                  <Input name="name" maxLength={60} aria-label="View name" />
                </label>
                <FieldError name="name" />
                <p className="text-xs text-slate-500">Keeps the current view, filters, sort and columns. Saving with an existing name replaces it.</p>
              </ActionForm>
            </div>
          </details>
          <ButtonLink href={`/requests/export${qs({ page: 1 })}`} variant="secondary" prefetch={false} className="h-[30px] px-2.5 text-[12px]">
            <Download className="h-3.5 w-3.5" aria-hidden /> Export CSV
          </ButtonLink>
        </>
      }
      toolbar={board || byTemplate || card || split ? filters : undefined}
      paging={card || split ? <Paging total={total} page={p.page} size={p.size} hrefFor={(n) => `/requests${qs({ page: n })}`} /> : undefined}
    >
      {board ? (
        <div className="p-4 md:p-6">
          <RequestBoard
            where={where}
            params={p}
            statuses={options.status}
            settings={settings}
            canEdit={can(user, "requests", "edit")}
            listHref={(statusId) => `/requests${qs({ layout: "list", statusId, page: 1 })}`}
          />
        </div>
      ) : byTemplate ? (
        <div className="p-4 md:p-6">
          <RequestTemplateView where={where} params={p} settings={settings} listHref={(templateId) => `/requests${qs({ layout: "list", templateId, page: 1 })}`} />
        </div>
      ) : card ? (
        <div className="p-4 md:p-6">
          <RequestCards rows={rows} />
        </div>
      ) : split ? (
        <div className="grid min-h-[60vh] lg:grid-cols-[minmax(18rem,24rem)_1fr]">
          <div className="border-r border-sd-border">
            <RequestCards rows={rows} compact open={p.open} />
          </div>
          <RequestPreview number={p.open} user={user} prefixes={settings} />
        </div>
      ) : (
        <RequestTable askAcknowledgement={(await getSetting("closureRules")).request.confirmAcknowledgement} rows={rows} filters={filters} columns={shown.map((c) => ({ key: c.key, label: c.label }))} options={{
            status: options.status,
            group: options.group,
            technician: options.technician,
            priority: options.priority,
            category: options.category,
            site: options.site,
            requestType: options.requestType,
            level: options.level,
            mode: options.mode,
            impact: options.impact,
            urgency: options.urgency,
            closureCode: options.closureCode,
          }}
          trash={p.view === "trash"}
          canCreate={can(user, "requests", "create")}
          paging={{
            total,
            page: p.page,
            size: p.size,
            prevHref: p.page > 1 ? `/requests${qs({ page: p.page - 1 })}` : null,
            nextHref: p.page < pages ? `/requests${qs({ page: p.page + 1 })}` : null,
            sizeHrefs: [25, 50, 100].map((size) => ({ size, href: `/requests${qs({ size, page: 1 })}` })),
          }}
        />
      )}
    </ListScreen>
  );
}
