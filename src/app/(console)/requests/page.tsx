import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ChevronDown } from "lucide-react";
import { ButtonLink, Input } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { loadRequestOptions } from "@/lib/requests/options";
import { LIST_COLUMNS, listQuery, parseColumns } from "@/lib/requests/list-columns";
import { buildListWhere, isOverdueNow, LIST_INCLUDE, parseListParams, SORTS, VIEWS } from "@/lib/requests/queries";
import { listSavedViews, viewHref } from "@/lib/saved-views";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { RequestBoard } from "./request-board";
import { RequestTemplateView } from "./request-template-view";
import { RequestTable, type RequestRow } from "./request-table";
import { deleteViewAction, saveViewAction } from "./view-actions";

const PAGE_SIZE = 25;

export default async function RequestsPage({ searchParams }: PageProps<"/requests">) {
  const user = await requireUser();
  const sp = await searchParams;
  const p = parseListParams(sp);
  const cols = parseColumns(sp.col);
  const qs = (patch: Parameters<typeof listQuery>[1] = {}) => listQuery(p, patch, cols);
  const where = buildListWhere(user, p);
  if (!where) redirect("/forbidden");
  // The trash has no board: moving deleted requests between statuses means nothing.
  const board = p.layout === "board" && p.view !== "trash";
  const byTemplate = p.layout === "templates" && p.view !== "trash";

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
      skip: (p.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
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
  }));
  const shown = LIST_COLUMNS.filter((c) => cols.includes(c.key));
  const currentQuery = qs({ page: 1 });
  const hiddenFor = (query: string, skip: string[] = []) =>
    [...new URLSearchParams(query.replace(/^\?/, "")).entries()]
      .filter(([k]) => !skip.includes(k))
      .map(([k, v], i) => <input key={`${k}-${i}`} type="hidden" name={k} value={v} />);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const filterSelect = (name: string, value: string, label: string, opts: { value: string; label: string }[], extra?: { value: string; label: string }) => (
    <select name={name} defaultValue={value} aria-label={label} className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm">
      <option value="">{label}: any</option>
      {extra ? <option value={extra.value}>{extra.label}</option> : null}
      {opts.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );

  return (
    <div>
      {/* The view selector: the current view as the page title, the others in a drop-down, as in the reference. */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <details className="relative">
          <summary className="flex cursor-pointer list-none items-center gap-1 rounded px-1 hover:bg-slate-100">
            <h1 className="text-lg font-semibold leading-7 text-sd-title">{VIEWS[p.view]}</h1>
            <ChevronDown className="h-4 w-4 text-slate-500" aria-hidden />
            <span className="ml-2 text-[13px] font-normal text-sd-muted">{`${total} request${total === 1 ? "" : "s"}`}</span>
          </summary>
          <nav className="absolute left-0 z-40 mt-1 w-[min(20rem,calc(100vw-2rem))] rounded-md border border-sd-border bg-white p-2 shadow-lg" aria-label="Request views">
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">Views</div>
            {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((v) => (
              <Link
                key={v}
                href={`/requests${qs({ view: v, page: 1 })}`}
                className={`block rounded px-2 py-1 text-[13px] ${v === p.view ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-700 hover:bg-slate-50"}`}
              >
                {VIEWS[v]}
              </Link>
            ))}
          </nav>
        </details>
        <div className="flex flex-wrap items-center gap-2">
          <ButtonLink href={`/requests/export${qs({ page: 1 })}`} variant="secondary" prefetch={false}>
            Export CSV
          </ButtonLink>
          {can(user, "requests", "create") ? <ButtonLink href="/requests/new">New request</ButtonLink> : null}
        </div>
      </div>
      {views.length ? (
        <nav className="mb-3 flex flex-wrap items-center gap-2 text-[13px]" aria-label="My views">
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
      <form className="mb-4 flex flex-wrap gap-2">
        {p.view !== "open" ? <input type="hidden" name="view" value={p.view} /> : null}
        {board || byTemplate ? <input type="hidden" name="layout" value={p.layout} /> : null}
        {p.templateId ? <input type="hidden" name="template" value={p.templateId} /> : null}
        {hiddenFor(currentQuery).filter((el) => el.props.name === "col")}
        <input name="q" defaultValue={p.q} placeholder="Search subject, requester or number" aria-label="Search requests" className="w-72 rounded-md border border-slate-300 px-3 py-1.5 text-sm" />
        {filterSelect("status", p.statusId, "Status", options.status)}
        {filterSelect("priority", p.priorityId, "Priority", options.priority)}
        {filterSelect("group", p.groupId, "Group", options.group, { value: "none", label: "No group" })}
        {filterSelect("technician", p.technicianId, "Technician", options.technician, { value: "none", label: "Unassigned" })}
        {filterSelect("service", p.serviceCategoryId, "Service category", serviceCategories)}
        {filterSelect("kind", p.kind, "Kind", [
          { value: "INCIDENT", label: "Incidents" },
          { value: "SERVICE_REQUEST", label: "Service requests" },
        ])}
        <select name="sort" defaultValue={p.sort} aria-label="Sort" className="rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm">
          {(Object.keys(SORTS) as (keyof typeof SORTS)[]).map((s) => (
            <option key={s} value={s}>
              {SORTS[s].label}
            </option>
          ))}
        </select>
        <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50">Apply</button>
        <Link href={`/requests${p.view !== "open" ? `?view=${p.view}` : ""}`} className="px-2 py-1.5 text-sm text-slate-500 hover:underline">
          Clear
        </Link>
      </form>
      <div className="mb-3 flex flex-wrap gap-2 text-sm">
        {p.templateId ? (
          <Link href={`/requests${qs({ templateId: "", page: 1 })}`} className="rounded-full border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-indigo-800 hover:bg-indigo-100" aria-label="Clear the template filter">
            Template: {p.templateId === "none" ? "No template" : (options.template.find((t) => t.value === p.templateId)?.label ?? "Removed template")} ×
          </Link>
        ) : null}
        {p.view !== "trash" ? (
          <nav aria-label="Layout" className="inline-flex overflow-hidden rounded-md border border-slate-300 bg-white">
            <Link href={`/requests${qs({ layout: "list", page: 1 })}`} aria-current={p.layout === "list" ? "page" : undefined} className={`px-3 py-1.5 ${p.layout === "list" ? "bg-indigo-50 font-medium text-indigo-700" : "hover:bg-slate-50"}`}>
              List
            </Link>
            <Link href={`/requests${qs({ layout: "board", page: 1 })}`} aria-current={board ? "page" : undefined} className={`border-l border-slate-300 px-3 py-1.5 ${board ? "bg-indigo-50 font-medium text-indigo-700" : "hover:bg-slate-50"}`}>
              Board
            </Link>
            <Link href={`/requests${qs({ layout: "templates", page: 1 })}`} aria-current={byTemplate ? "page" : undefined} className={`border-l border-slate-300 px-3 py-1.5 ${byTemplate ? "bg-indigo-50 font-medium text-indigo-700" : "hover:bg-slate-50"}`}>
              By template
            </Link>
          </nav>
        ) : null}
        {board || byTemplate ? null : (
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-md border border-slate-300 bg-white px-3 py-1.5 hover:bg-slate-50">Columns</summary>
          <form className="absolute z-20 mt-1 w-56 space-y-1 rounded-md border border-slate-200 bg-white p-3 shadow-lg">
            {hiddenFor(currentQuery, ["col"])}
            {LIST_COLUMNS.map((c) => (
              <label key={c.key} className="flex items-center gap-2">
                <input type="checkbox" name="col" value={c.key} defaultChecked={cols.includes(c.key)} />
                {c.label}
              </label>
            ))}
            <button className="mt-2 rounded-md border border-slate-300 px-3 py-1 hover:bg-slate-50">Show columns</button>
          </form>
        </details>
        )}
        <details className="relative">
          <summary className="cursor-pointer list-none rounded-md border border-slate-300 bg-white px-3 py-1.5 hover:bg-slate-50">Save this view</summary>
          <div className="absolute z-20 mt-1 w-[min(18rem,calc(100vw-2rem))] rounded-md border border-slate-200 bg-white p-3 shadow-lg">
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
      </div>
      {board ? (
        <RequestBoard
          where={where}
          params={p}
          statuses={options.status}
          settings={settings}
          canEdit={can(user, "requests", "edit")}
          listHref={(statusId) => `/requests${qs({ layout: "list", statusId, page: 1 })}`}
        />
      ) : byTemplate ? (
        <RequestTemplateView where={where} params={p} settings={settings} listHref={(templateId) => `/requests${qs({ layout: "list", templateId, page: 1 })}`} />
      ) : (
        <RequestTable rows={rows} columns={shown.map((c) => ({ key: c.key, label: c.label }))} options={{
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
          }} trash={p.view === "trash"} />
      )}
      {!board && !byTemplate && pages > 1 ? (
        <div className="mt-4 flex items-center gap-3 text-sm">
          {p.page > 1 ? <Link href={`/requests${qs({ page: p.page - 1 })}`} className="text-indigo-700">← Previous</Link> : null}
          <span>
            Page {p.page} of {pages}
          </span>
          {p.page < pages ? <Link href={`/requests${qs({ page: p.page + 1 })}`} className="text-indigo-700">Next →</Link> : null}
        </div>
      ) : null}
    </div>
  );
}
