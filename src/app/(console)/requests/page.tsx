import { DateTime } from "luxon";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { FavouriteStar, favouriteMenu } from "@/components/favourite-star";
import { Archive, CalendarClock, Columns2, Columns3, LayoutGrid, List, PanelRight, SquareKanban, Trash2 } from "lucide-react";
import { requestViewSections } from "@/lib/requests/view-menu";
import { FilterPanel, ListScreen, listToolButton, menuItem, NewSplitButton, Paging, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { cx, Input } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { customViewKey } from "@/lib/favourite-views";
import { favouriteStateFor } from "@/lib/favourite-views-store";
import { onlineUserIds } from "@/lib/presence";
import { loadRequestOptions } from "@/lib/requests/options";
import { DEFAULT_COLUMNS, LIST_COLUMNS, listQuery, parseColumns, type ColumnKey } from "@/lib/requests/list-columns";
import { requestListActivity, requestListCells } from "@/lib/requests/list-cells-data";
import { RowColoursMenu } from "@/components/row-colours-menu";
import { colourColumnsOf, requestColourValue, ROW_COLOUR_LISTS, rowColour } from "@/lib/row-colours";
import { rowColoursFor } from "@/lib/row-colours-store";
import { colourValuesFor } from "@/lib/row-colours-values";
import { fieldColumnKey, fieldColumns, fieldOf, fieldSorts, fieldText } from "@/lib/list-fields";
import { buildListWhere, COLUMN_SEARCH, columnSearchParam, fieldSearchParam, isOverdueNow, isUnreadFor, LIST_INCLUDE, maintenanceRequestIds, parseListParams, requestOrderBy, updatedByMeIds, VIEWS } from "@/lib/requests/queries";
import { effectiveTimeFilter, TIME_FILTERS, timeFilterLabel, type SavedTimeFilter } from "@/lib/requests/time-filter";
import { requestTimeFilterFor } from "@/lib/requests/time-filter-store";
import { firstWeekday } from "@/lib/instance";
import { CREATED_LAST_24_HOURS } from "@/lib/dashboards/inflow";
import { isRequestComputedSort, REQUEST_SORTS } from "@/lib/requests/sort";
import { columnSearchIds, requestFieldDefs, requestFieldSortIds, requestSortIds } from "@/lib/requests/sort-ids";
import { DensitySwitch } from "@/components/density-switch";
import { TableSettings } from "@/components/table-settings";
import { inIdOrder } from "@/lib/list-table";
import { listDensityFor, listRefreshFor } from "@/lib/list-refresh-store";
import { listMark } from "@/lib/requests/live";
import { LiveRequests } from "@/components/live-requests";
import { CriteriaEditor } from "@/components/criteria-editor";
import { criteriaCustomFields } from "@/lib/requests/criteria-fields";
import { listSavedViews, viewHref } from "@/lib/saved-views";
import { formatRef } from "@/lib/requests/ref";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { RequestExportMenu } from "./export-menu";
import { RequestBoard, RequestBoardTools } from "./request-board";
import { BOARD_SORTS } from "@/lib/requests/board";
import { loadRequestBoard } from "@/lib/requests/board-data";
import { PAGE_SIZES } from "@/lib/list-table";
import { RequestSortMenu } from "./request-sort-menu";
import { RequestCards } from "./request-cards";
import { RequestPeek } from "./request-peek";
import { RequestPreview } from "./request-preview";
import { RequestTemplateView } from "./request-template-view";
import { RequestTable, type RequestRow } from "./request-table";
import { deleteViewAction, saveViewAction, setTimeFilterAction } from "./view-actions";
import { appToday, CREATED_FROM_DAY, createdBoxes, createdFromBoxes } from "@/lib/requests/created-span";
import { requestRefPrefixes } from "@/lib/requests/ref-prefixes";

/** Phase 221: a group's view under My groups, as a favourite's key. */
const groupViewKey = (id: string) => `grp_${id}`;
/** Phase 383: a received or completed day, or a span of days, as the filter chip says it. */
const daysLabel = (v: string) => {
  // Phase 405: a span the filter panel left open at its start says where it ends.
  if (v.startsWith(`${CREATED_FROM_DAY}..`)) return `up to ${DateTime.fromISO(v.split("..")[1]).toFormat("d LLL yyyy")}`;
  const [a, b] = v.split("..").map((d) => DateTime.fromISO(d).toFormat("d LLL yyyy"));
  return b ? `${a} to ${b}` : `on ${a}`;
};

/** A 25px icon button at the right end of the toolbar (export, rows per page). */
const iconTool = "inline-flex h-[1.6667rem] w-[1.6667rem] items-center justify-center rounded text-slate-600 hover:bg-slate-100";

export default async function RequestsPage({ searchParams }: PageProps<"/requests">) {
  const user = await requireUser();
  // Phase 402: what the list stands on, read before it: a change while it is drawn redraws it.
  const liveMark = await listMark(user);
  const sp = await searchParams;
  const p = parseListParams(sp);
  const cols = parseColumns(sp.col);
  const qs = (patch: Parameters<typeof listQuery>[1] = {}) => listQuery(p, patch, cols);
  // Phase 405: the filter panel's Created from and to boxes become the one `created` value the
  // address keeps (a day, or a span with both ends), so chips, saved views and the export read it as before.
  // The boxes themselves never stay in the address, filled or empty.
  if (typeof sp.created_from === "string" || typeof sp.created_to === "string") redirect(`/requests${qs({ created: createdFromBoxes(p.created, sp.created_from, sp.created_to, appToday()), page: 1 })}`);
  // Two views come from the history table, so their ids are looked up first.
  // Phase 216: the request's additional fields are sort columns and columns too, while active;
  // Phase 222: and their columns are searched in the column search row.
  const fieldDefs = await requestFieldDefs();
  const extra = {
    fieldDefs,
    // Phase 234: the column searches matched in other tables (Last updated by, Maintenance).
    searchIds: await columnSearchIds(p.cs),
    ...(p.view === "updated_by_me" ? { updatedIds: await updatedByMeIds(user.id) } : p.view === "from_maintenance" ? { maintenanceIds: await maintenanceRequestIds() } : {}),
    firstWeekday: await firstWeekday(),
    // Phase 405: the request prefixes, so the search box reads "inc 42" as the global search does.
    ...(p.q ? { refPrefixes: await requestRefPrefixes() } : {}),
  };
  // Phase 238: the person's Time Filter, unless the address names a range. It applies to the
  // query only: `p` (and so every link, saved view and export address) keeps the address's own.
  const time = effectiveTimeFilter(p, p.range ? "all" : await requestTimeFilterFor(user.id));
  const where = buildListWhere(user, { ...p, ...time }, new Date(), extra);
  if (!where) redirect("/forbidden");
  // The trash has no board: moving deleted requests between statuses means nothing.
  const board = p.layout === "board" && p.view !== "trash";
  const byTemplate = p.layout === "templates" && p.view !== "trash";
  const card = p.layout === "card" && p.view !== "trash";
  const split = p.layout === "split" && p.view !== "trash";
  const list = !board && !byTemplate && !card && !split;
  const trash = p.view === "trash";

  const serviceCategories = (await db.serviceCategory.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } })).map((c) => ({ value: c.id, label: c.name }));
  // Phase 213: a sort worked out per request (people and pick lists) pages through its ids, the
  // view's newest REQUEST_SORT_CANDIDATES at most; the board and By template keep their own order.
  const computed = p.sort && isRequestComputedSort(p.sort) && !board && !byTemplate ? p.sort : null;
  const field = p.sort && !board && !byTemplate ? fieldOf(fieldDefs, p.sort) : undefined;
  const sortedIds = field ? await requestFieldSortIds(where, field, p.dir) : computed ? await requestSortIds(where, computed, p.dir) : null;
  const pageIds = sortedIds?.slice((p.page - 1) * p.size, p.page * p.size) ?? [];
  const include = { ...LIST_INCLUDE, site: { select: { name: true, timeZone: true } }, category: { select: { name: true } } };
  const [settings, options, views, total, requests, closureRules, refreshEvery, density] = await Promise.all([
    getSetting("requests"),
    loadRequestOptions(),
    listSavedViews(user.id),
    sortedIds ? sortedIds.length : db.request.count({ where }),
    board || byTemplate
      ? []
      : sortedIds
        ? db.request.findMany({ where: { id: { in: pageIds } }, include }).then((found) => inIdOrder(pageIds, found))
        : db.request.findMany({ where, include, orderBy: requestOrderBy(p), skip: (p.page - 1) * p.size, take: p.size }),
    getSetting("closureRules"),
    listRefreshFor(user.id, "requests"),
    listDensityFor(user.id, "requests"),
  ]);
  // Phase 221: the person's active technician groups, for My groups in the view menu.
  const myGroups = (
    await db.technicianGroupMember.findMany({ where: { userId: user.id, group: { isActive: true } }, select: { group: { select: { id: true, name: true } } } })
  )
    .map((m) => m.group)
    .sort((a, b) => a.name.localeCompare(b.name));
  // Phase 231: the person's row colours (by status, priority or category), in the list and the cards.
  const [colours, colourValues] = await Promise.all([rowColoursFor(user.id, "requests"), list || card ? colourValuesFor("requests") : null]);
  const colourValue = (r: { statusId: string; priorityId: string | null; categoryId: string | null }) => requestColourValue(r, colours.by);
  // The list's own columns in their order, then the chosen additional fields that are still active.
  const shownFields = cols.flatMap((k) => {
    const f = fieldOf(fieldDefs, k);
    return f ? [f] : [];
  });
  const shown: { key: ColumnKey; label: string }[] = [
    ...LIST_COLUMNS.filter((c) => cols.includes(c.key)).map((c) => ({ key: c.key as ColumnKey, label: c.label })),
    ...shownFields.map((f) => ({ key: fieldColumnKey(f.key) as ColumnKey, label: f.label })),
  ];
  // One query for the technicians' presence dots; Phase 229: and the reference's other columns, read
  // for this page's requests when the table shows them.
  // Phase 230: and the tasks done and who is working on each.
  const [online, cells, activity] = await Promise.all([
    onlineUserIds(requests.flatMap((r) => (r.technicianId ? [r.technicianId] : []))),
    list ? requestListCells(requests.map((r) => r.id), cols) : new Map<string, never>(),
    list ? requestListActivity(requests.map((r) => r.id), cols, user.id) : new Map<string, never>(),
  ]);
  const now = new Date();
  const rows: RequestRow[] = requests.map((r) => ({
    id: r.id,
    number: r.number,
    ref: formatRef(r, settings),
    kind: r.kind,
    subject: r.subject,
    requester: r.requester.name,
    requesterVip: r.requester.isVip,
    technician: r.technician?.name ?? null,
    technicianOnline: Boolean(r.technicianId && online.has(r.technicianId)),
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
    unread: isUnreadFor(user.id, r),
    quickViewHref: `/requests${qs({ layout: "split", open: r.number })}`,
    // Phase 216: the chosen additional fields, as the request's page shows them.
    fields: Object.fromEntries(shownFields.map((f) => [fieldColumnKey(f.key), fieldText(f, r.customFields)])),
    cells: cells.get(r.id),
    progress: activity.get(r.id)?.progress,
    working: activity.get(r.id)?.working,
    colour: list ? rowColour(colours, colourValue(r), "list") : card ? rowColour(colours, colourValue(r), "template") : null,
  }));
  const currentQuery = qs({ page: 1 });
  const entries = (query: string, skip: string[] = []) => [...new URLSearchParams(query.replace(/^\?/, "")).entries()].filter(([k]) => !skip.includes(k));
  const hiddenFor = (query: string, skip: string[] = []) => entries(query, skip).map(([k, v], i) => <input key={`${k}-${i}`} type="hidden" name={k} value={v} />);
  const control = "h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem]";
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

  // The filter icon after the title: the field filters and the sort. The search, the view,
  // the layout and the columns ride along as hidden inputs.
  // Phase 405: the created days the panel's two boxes show (null for none, or a value of another kind).
  const createdDays = createdBoxes(p.created);
  const filters = (
    <>
      <FilterPanel active={Boolean(p.statusId || p.priorityId || p.groupId || p.technicianId || p.serviceCategoryId || p.kind || p.siteId || createdDays)}>
        <form className="flex flex-wrap items-center gap-2">
          {hiddenFor(currentQuery, ["status", "priority", "group", "technician", "service", "kind", "site"])}
          {filterSelect("status", p.statusId, "Status", options.status)}
          {filterSelect("priority", p.priorityId, "Priority", options.priority, { value: "none", label: "Not set" })}
          {filterSelect("group", p.groupId, "Group", options.group, { value: "none", label: "No group" })}
          {filterSelect("technician", p.technicianId, "Technician", options.technician, { value: "none", label: "Unassigned" })}
          {/* Phase 371: the Home dashboard's site filter carries over here. */}
          {filterSelect("site", p.siteId, "Site", options.site, { value: "none", label: "No site" })}
          {filterSelect("service", p.serviceCategoryId, "Service category", serviceCategories)}
          {filterSelect("kind", p.kind, "Kind", [
            { value: "INCIDENT", label: "Incidents" },
            { value: "SERVICE_REQUEST", label: "Service requests" },
          ])}
          {/* Phase 405: created from and to, both days included; one may stay empty (from the start, or up to today). */}
          <label className="flex max-w-full flex-wrap items-center gap-1.5 text-[0.8667rem] text-sd-muted">
            Created from
            <input type="date" name="created_from" defaultValue={createdDays?.from ?? ""} className={control} />
          </label>
          <label className="flex max-w-full flex-wrap items-center gap-1.5 text-[0.8667rem] text-sd-muted">
            <span aria-hidden>to</span>
            <input type="date" name="created_to" aria-label="Created to" defaultValue={createdDays?.to ?? ""} className={control} />
          </label>
          <button className={listToolButton}>Apply</button>
          <Link href={`/requests${qs({ statusId: "", priorityId: "", groupId: "", technicianId: "", serviceCategoryId: "", kind: "", siteId: "", created: createdDays ? "" : p.created, page: 1 })}`} className="px-2 text-[0.8667rem] text-sd-muted hover:underline">
            Clear
          </Link>
        </form>
      </FilterPanel>
      {/* The reference's custom view conditions: any request field, all or any of them. */}
      <details data-menu="advanced" className="relative" open={Boolean(sp.advopen)}>
        <summary className={cx("cursor-pointer list-none rounded px-2 py-1 text-[0.8667rem] hover:bg-slate-100", p.adv ? "font-semibold text-indigo-700" : "text-slate-600")}>
          Advanced filter{p.adv ? ` (${p.adv.conditions.length})` : ""}
        </summary>
        <form className="absolute left-0 z-30 mt-1 w-[min(44rem,92vw)] space-y-3 rounded-md border border-sd-border bg-white p-3 shadow-lg">
          {hiddenFor(currentQuery, ["adv"])}
          <CriteriaEditor name="adv" initial={p.adv ?? { match: "all", conditions: [] }} options={options} customFields={await criteriaCustomFields()} />
          <div className="flex items-center gap-3">
            <button className={listToolButton}>Apply</button>
            {p.adv ? (
              <Link href={`/requests${qs({ adv: null, page: 1 })}`} className="text-[0.8667rem] text-sd-muted hover:underline">
                Clear conditions
              </Link>
            ) : null}
            <span className="text-xs text-slate-500">Save the result with &quot;Save this view&quot; in the view list.</span>
          </div>
        </form>
      </details>
      {p.templateId ? (
        <Link href={`/requests${qs({ templateId: "", page: 1 })}`} className="inline-flex h-6 items-center rounded-full border border-indigo-300 bg-indigo-50 px-3 text-[0.8rem] text-indigo-800 hover:bg-indigo-100" aria-label="Clear the template filter">
          Template: {p.templateId === "none" ? "No template" : (options.template.find((t) => t.value === p.templateId)?.label ?? "Removed template")} ×
        </Link>
      ) : null}
      {p.due ? (
        <Link href={`/requests${qs({ due: "", page: 1 })}`} className="inline-flex h-6 items-center rounded-full border border-indigo-300 bg-indigo-50 px-3 text-[0.8rem] text-indigo-800 hover:bg-indigo-100" aria-label="Clear the due day filter">
          Due {daysLabel(p.due)} ×
        </Link>
      ) : null}
      {/* Phase 371: what a Home dashboard link narrowed the list to, each removable. */}
      {[
        p.created ? { label: `Received ${p.created === CREATED_LAST_24_HOURS ? "in the last 24 hours" : daysLabel(p.created)}`, what: "received day", patch: { created: "" } } : null,
        p.completed ? { label: `Completed ${daysLabel(p.completed)}`, what: "completed day", patch: { completed: "" } } : null,
        p.missed ? { label: "Past the resolution target", what: "past target", patch: { missed: false } } : null,
        p.approaching ? { label: `Due within ${p.approaching === 60 ? "60" : `${p.approaching - 60}–${p.approaching}`} minutes`, what: "approaching target", patch: { approaching: 0 } } : null,
      ]
        .filter((c) => c !== null)
        .map((c) => (
          <Link key={c.what} href={`/requests${qs({ ...c.patch, page: 1 })}`} className="inline-flex h-6 items-center rounded-full border border-indigo-300 bg-indigo-50 px-3 text-[0.8rem] text-indigo-800 hover:bg-indigo-100" aria-label={`Clear the ${c.what} filter`}>
            {c.label} ×
          </Link>
        ))}
    </>
  );

  // Phase 219: the person's favourite views and the view search in the view menu, as on the other lists.
  // Phase 221: All my groups sits under My groups, with a view per group the person belongs to.
  const viewLinks = (Object.keys(VIEWS) as (keyof typeof VIEWS)[])
    .filter((v) => v !== "my_groups")
    // Leaving a group's view leaves its group; a group filter set in the filter panel stays.
    .map((v) => ({ key: v, label: VIEWS[v], href: `/requests${qs({ view: v, ...(p.view === "my_groups" ? { groupId: "" } : {}), page: 1, open: null })}` }));
  const groupLinks = [
    ...myGroups.map((g) => ({ key: groupViewKey(g.id), label: g.name, href: `/requests${qs({ view: "my_groups", groupId: g.id, page: 1, open: null })}` })),
    { key: "my_groups", label: VIEWS.my_groups, href: `/requests${qs({ view: "my_groups", groupId: "", page: 1, open: null })}` },
  ];
  const groupView = p.view === "my_groups" && p.groupId ? myGroups.find((g) => g.id === p.groupId) : undefined;
  const currentView = groupView ? groupViewKey(groupView.id) : p.view;
  const { keys: favKeys, pinned } = await favouriteStateFor(user.id, "requests");
  const fav = favouriteMenu(
    "requests",
    favKeys,
    [...viewLinks, ...groupLinks],
    views.map((v) => ({ id: v.id, name: v.name, href: viewHref(v) })),
    currentView,
    pinned,
  );
  // Phase 221: the reference's Request type switch, kept with the view.
  const kinds = [
    { value: "INCIDENT", label: "Incidents" },
    { value: "SERVICE_REQUEST", label: "Service requests" },
    { value: "", label: "Both" },
  ];
  const kindNow = p.kind === "INCIDENT" || p.kind === "SERVICE_REQUEST" ? p.kind : "";

  // Phase 242: the reference's sections: My groups, Public views and Shared requests (by name), with
  // Trash and Archived requests at the foot.
  const menuSections = requestViewSections(viewLinks);

  // Saved views sit in the view drop-down, under the built-in views.
  const saved = (
    <>
      {views.length ? (
        <nav aria-label="My views" data-view-section className="pb-1">
          <div className="px-2 pb-1 pt-1 text-[0.75rem] font-semibold text-slate-400">My views</div>
          {views.map((v) => (
            <div key={v.id} data-view-label={v.name} className="flex items-center gap-1 rounded pl-2 hover:bg-slate-50">
              <Link href={viewHref(v)} className="min-w-0 flex-1 truncate py-1 text-[0.8667rem] text-slate-700 hover:text-indigo-700">
                {v.name}
              </Link>
              <FavouriteStar list="requests" viewKey={customViewKey(v.id)} label={v.name} on={favKeys.includes(customViewKey(v.id))} />
              <ConfirmButton action={deleteViewAction.bind(null, v.id)} label="×" variant="ghost" confirm={`Remove the view "${v.name}"?`} ariaLabel={`Remove view ${v.name}`} className="h-6! px-1.5!" />
            </div>
          ))}
        </nav>
      ) : null}
      <details className="px-2 py-1">
        <summary className="cursor-pointer list-none text-[0.8667rem] text-indigo-700 hover:underline">Save this view</summary>
        <ActionForm action={saveViewAction} submitLabel="Save view" className="mt-2 space-y-2">
          <input type="hidden" name="query" value={currentQuery} />
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">View name</span>
            <Input name="name" maxLength={60} aria-label="View name" />
          </label>
          <FieldError name="name" />
          <p className="text-xs text-slate-500">Keeps the current view, filters, sort and columns. Saving with an existing name replaces it.</p>
        </ActionForm>
      </details>
      <nav aria-label="Request type" className="mt-1 border-t border-sd-border px-2 pb-1 pt-1">
        <div className="pb-1 text-[0.75rem] font-semibold text-slate-400">Request type</div>
        <div className="inline-flex overflow-hidden rounded border border-sd-input">
          {kinds.map((k, i) => (
            <Link
              key={k.label}
              href={`/requests${qs({ kind: k.value, page: 1, open: null })}`}
              aria-current={k.value === kindNow ? "page" : undefined}
              className={cx("px-2.5 py-1 text-[0.8125rem]", i > 0 && "border-l border-sd-input", k.value === kindNow ? "bg-indigo-50 font-medium text-indigo-700" : "text-slate-700 hover:bg-slate-50")}
            >
              {k.label}
            </Link>
          ))}
        </div>
      </nav>
    </>
  );

  // Phase 238: the reference's Time Filter, on each request's last activity (Phase 77's "Updated
  // during"). A choice is kept for the person on every view; a range in the address (an older link,
  // a saved view, the custom range below) wins for that page. Shown as the icon alone on All.
  const timeLabel = time.range ? timeFilterLabel(time.range, time.from, time.to) : TIME_FILTERS.all;
  const timeAll = !time.range || time.range === "all";
  const timeRange = (
    <details data-menu="range" className="relative">
      <summary title="Time filter" aria-label={`Time filter: ${timeLabel}`} className={cx("flex h-[2rem] cursor-pointer list-none items-center gap-1.5 rounded border border-sd-input bg-white px-2.5 text-[0.8667rem]", timeAll ? "text-slate-600" : "text-indigo-700")}>
        <CalendarClock className="h-4 w-4" aria-hidden />
        {timeAll ? null : <span>{timeLabel}</span>}
      </summary>
      <div className="absolute right-0 z-30 mt-1 w-60 rounded-md border border-sd-border bg-white py-1 shadow-lg">
        <div className="px-3 pb-1 pt-1 text-[0.75rem] font-semibold text-slate-400">Time filter</div>
        <form action={setTimeFilterAction}>
          <input type="hidden" name="query" value={currentQuery} />
          {(Object.keys(TIME_FILTERS) as SavedTimeFilter[]).map((k) => (
            <button key={k} name="range" value={k} aria-current={time.range === k ? "true" : undefined} className={cx(menuItem, time.range === k && "font-semibold")}>
              {TIME_FILTERS[k]}
            </button>
          ))}
        </form>
        <form className="space-y-2 border-t border-sd-border px-3 py-2 text-[0.8667rem]">
          {hiddenFor(currentQuery, ["range", "from", "to"])}
          <input type="hidden" name="range" value="custom" />
          <div className="font-medium text-slate-700">Custom range</div>
          <label className="flex items-center justify-between gap-2">
            From <input type="date" name="from" defaultValue={p.from} className={control} />
          </label>
          <label className="flex items-center justify-between gap-2">
            To <input type="date" name="to" defaultValue={p.to} className={control} />
          </label>
          <button className={listToolButton}>Apply</button>
        </form>
      </div>
    </details>
  );

  // The toolbar pieces the server builds (they take functions or need the query string).
  const keep: Record<string, string[]> = {};
  for (const [k, v] of entries(qs({ q: "", page: 1 }))) (keep[k] ??= []).push(v);
  const search = <ToolbarSearch value={p.q} label="Search requests" keep={keep} />;
  const newButton =
    can(user, "requests", "create") && !trash ? (
      <NewSplitButton
        href="/requests/new"
        label="New request"
        templates={options.template.map((t) => ({ id: t.value, name: t.label }))}
        templateHref={(id) => `/requests/new?template=${id}`}
        templatesLabel="New request from a template"
      />
    ) : null;
  const columnsMenu = (
    <details data-menu="columns" className="relative">
      <summary title="Columns" aria-label="Columns" className={cx(iconTool, "cursor-pointer list-none")}>
        <Columns3 className="h-4 w-4" aria-hidden />
      </summary>
      <form className="absolute left-0 z-30 mt-1 w-56 space-y-1 rounded-md border border-sd-border bg-white p-3 text-[0.8667rem] shadow-lg">
        {hiddenFor(currentQuery, ["col"])}
        {/* Phase 229: over thirty columns now, so the list scrolls under the button. */}
        <div className="max-h-80 space-y-1 overflow-y-auto pr-1">
          {[...LIST_COLUMNS.map((c) => ({ key: c.key as string, label: c.label })), ...fieldColumns(fieldDefs)].map((c) => (
            <label key={c.key} className="flex items-center gap-2">
              <input type="checkbox" name="col" value={c.key} defaultChecked={cols.includes(c.key as ColumnKey)} />
              {c.label}
            </label>
          ))}
        </div>
        <button className={cx(listToolButton, "mt-2")}>Show columns</button>
      </form>
    </details>
  );
  // Phase 233: the reference's Data Export (CSV): all data, the current view, or (in the list,
  // which knows the ticked rows) the selected requests.
  const exportLink = <RequestExportMenu viewQuery={qs({ page: 1 })} />;
  // Phase 213: the reference's Table settings (sort by column, rows per page, refresh frequency),
  // where the rows-per-page menu and the filter panel's sort were. The rest of the address rides along.
  const settingsKeep: Record<string, string[]> = {};
  for (const [k, v] of entries(currentQuery, ["sort", "dir", "size", "page"])) (settingsKeep[k] ??= []).push(v);
  // Phase 231: the reference's Row Color Settings, on the list and the cards.
  const rowColoursMenu = colourValues ? <RowColoursMenu list="requests" prefs={colours} fields={ROW_COLOUR_LISTS.requests} values={colourValues} columns={colourColumnsOf("requests")} /> : null;
  const tools = (
    <>
      <LiveRequests mark={liveMark} />
      {rowColoursMenu}
      <TableSettings action="/requests" sorts={{ ...REQUEST_SORTS, ...fieldSorts(fieldDefs) }} sort={p.sort} dir={p.dir} size={p.size} keep={settingsKeep} defaultOrder="Newest first" refresh={{ list: "requests", minutes: refreshEvery }} density={density} />
    </>
  );
  const paging = <Paging total={total} page={p.page} size={p.size} hrefFor={(n) => `/requests${qs({ page: n })}`} />;
  const layoutLink = (on: boolean, border = true) =>
    cx("flex items-center gap-1 px-2.5", border && "border-l border-sd-input", on ? "bg-indigo-50 text-indigo-700" : "hover:bg-slate-50");
  // Phase 409: the board's columns for its grouping (`by`), read once for the board and its tools.
  const boardData = board ? await loadRequestBoard(user, where, p, options) : null;
  // Phase 409: the sort control of the layouts without column heads. The board sorts by what the
  // database orders itself; Card and Split by all the list's sorts, and choose their page size here.
  const sortMenu =
    board || card || split ? (
      <RequestSortMenu
        sorts={board ? BOARD_SORTS : { ...REQUEST_SORTS, ...fieldSorts(fieldDefs) }}
        sort={p.sort}
        dir={p.dir}
        defaultOrder="Newest first"
        hrefFor={(patch) => `/requests${qs({ ...(patch as Parameters<typeof listQuery>[1]), page: 1 })}`}
        {...(board ? {} : { size: p.size, sizes: PAGE_SIZES })}
      />
    ) : null;

  // Phase 447: the person escalated a request they may no longer open, now that a manager has it.
  const escalatedAway = typeof sp.escalated === "string" && /^\d{1,10}$/.test(sp.escalated) ? sp.escalated : null;
  return (
    <ListScreen
      above={
        escalatedAway ? (
          <p role="status" data-escalated-away className="rounded-t-xl border-b border-green-200 bg-green-50 px-4 py-3 text-sm text-green-900 md:px-6">
            Request {escalatedAway} is escalated and now with the manager. It has left your requests.
          </p>
        ) : undefined
      }
      selector={
        <ViewSelector
          title={groupView ? groupView.name : VIEWS[p.view]}
          label="Request views"
          current={currentView}
          views={viewLinks}
          search={fav.search}
          favourites={<div data-view-section>{fav.favourites}</div>}
          star={fav.star}
          sections={[
            { label: "My groups", views: myGroups.length ? groupLinks : [] },
            { label: "Public views", views: menuSections.publicViews },
            { label: "Shared requests", views: menuSections.shared },
          ]}
          saved={saved}
          foot={menuSections.foot.map((v) => ({
            ...v,
            icon: v.key === "trash" ? <Trash2 className="h-3.5 w-3.5 text-sd-muted" aria-hidden /> : <Archive className="h-3.5 w-3.5 text-sd-muted" aria-hidden />,
          }))}
        />
      }
      filter={
        <>
          {filters}
          {/* Phase 220: pinned favourites, after the filters as the reference places them. */}
          {fav.quickLinks}
        </>
      }
      right={
        trash ? null : (
          <>
          {/* Phase 409: the board's Group by and Manage columns, then the period, the sort and the layouts, as the reference orders them. */}
          {boardData ? <RequestBoardTools board={boardData} hrefFor={(by) => `/requests${qs({ by, page: 1 })}`} /> : null}
          {timeRange}
          {sortMenu}
          {/* Phase 428: Compact and Comfort rows; the other layouts have no rows, and a phone shows cards. */}
          {list ? <DensitySwitch list="requests" density={density} className="max-sm:hidden" /> : null}
          <nav aria-label="Layout"className="inline-flex h-[2rem] overflow-hidden rounded border border-sd-input bg-white">
            <Link href={`/requests${qs({ layout: "list", page: 1 })}`} aria-current={p.layout === "list" ? "page" : undefined} title="List view" className={layoutLink(p.layout === "list", false)}>
              <List className="h-4 w-4" aria-hidden />
              <span className="sr-only">List</span>
            </Link>
            <Link href={`/requests${qs({ layout: "board", page: 1 })}`} aria-current={board ? "page" : undefined} title="Board view" className={layoutLink(board)}>
              <SquareKanban className="h-4 w-4" aria-hidden />
              <span className="sr-only">Board</span>
            </Link>
            <Link href={`/requests${qs({ layout: "card", page: 1 })}`} aria-current={card ? "page" : undefined} title="Card view" className={layoutLink(card)}>
              <LayoutGrid className="h-4 w-4" aria-hidden />
              <span className="sr-only">Card</span>
            </Link>
            <Link href={`/requests${qs({ layout: "split", page: 1 })}`} aria-current={split ? "page" : undefined} title="Split view" className={layoutLink(split)}>
              <PanelRight className="h-4 w-4" aria-hidden />
              <span className="sr-only">Split</span>
            </Link>
            <Link href={`/requests${qs({ layout: "templates", page: 1 })}`} aria-current={byTemplate ? "page" : undefined} title="By template" className={layoutLink(byTemplate)}>
              <Columns2 className="h-4 w-4" aria-hidden />
              <span className="sr-only">By template</span>
            </Link>
          </nav>
          </>
        )
      }
      toolbar={
        list ? undefined : (
          <>
            {search}
            {newButton}
          </>
        )
      }
      paging={card || split ? paging : undefined}
      // The list layout shows the export in its own toolbar; the other layouts keep it here.
      // Phase 409: and the page's own refresh (it draws nothing here), which the list has in its toolbar.
      tools={
        list ? undefined : (
          <>
            <LiveRequests mark={liveMark} />
            {exportLink}
            {card ? rowColoursMenu : null}
          </>
        )
      }
    >
      {board && boardData ? (
        <div className="p-4 md:p-6">
          <RequestBoard user={user} board={boardData} where={where} params={p} settings={settings} listHref={(filter) => `/requests${qs({ layout: "list", ...filter, page: 1 })}`} />
        </div>
      ) : byTemplate ? (
        <div className="p-4 md:p-6">
          <RequestTemplateView where={where} params={p} settings={settings} listHref={(templateId) => `/requests${qs({ layout: "list", templateId, page: 1 })}`} />
        </div>
      ) : card ? (
        <div className="p-4 md:p-6">
          <RequestCards rows={rows} opacity={colours.opacity} />
        </div>
      ) : split ? (
        <div className="grid min-h-[60vh] lg:grid-cols-[minmax(18rem,24rem)_1fr]">
          <div className="border-r border-sd-border">
            <RequestCards rows={rows} compact open={p.open} />
          </div>
          <RequestPreview number={p.open} user={user} prefixes={settings} />
        </div>
      ) : (
        <RequestPeek numbers={trash ? [] : rows.map((r) => r.number)}>
        <RequestTable
          askAcknowledgement={closureRules.request.confirmAcknowledgement}
          rows={rows}
          columns={shown.map((c) => ({ key: c.key, label: c.label }))}
          // The standard columns make room on a laptop; columns a person chose stay as chosen.
          narrowHide={cols === DEFAULT_COLUMNS ? ["group", "created"] : []}
          options={{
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
          trash={trash}
          columnsMenu={columnsMenu}
          search={search}
          newButton={newButton}
          paging={paging}
          tools={tools}
          exportQuery={qs({ page: 1 })}
          compact={density === "compact"}
          colours={colours}
          columnSearch={{
            // Phase 222: the shown additional field columns have their boxes too (`cs_cf.<key>`).
            params: Object.fromEntries([...COLUMN_SEARCH.map((k) => [k, columnSearchParam(k)]), ...shownFields.map((f) => [fieldColumnKey(f.key), fieldSearchParam(f.key)])]),
            values: { ...(p.cs as Record<string, string>), ...Object.fromEntries(Object.entries(p.csf).map(([k, v]) => [fieldColumnKey(k), v])) },
            hidden: hiddenFor(currentQuery, [...COLUMN_SEARCH.map(columnSearchParam), ...shownFields.map((f) => fieldSearchParam(f.key)), ...Object.keys(p.csf).map(fieldSearchParam)]),
            clearHref: `/requests${qs({ cs: {}, csf: {}, page: 1 })}`,
          }}
          sort={{
            current: p.sort,
            dir: p.dir,
            number: `/requests${qs({ sort: "id", dir: "desc", page: 1 })}`,
            due: `/requests${qs({ sort: "dueBy", dir: "asc", page: 1 })}`,
            // Newest first (the list's own order), then oldest first, then back.
            created: `/requests${qs(p.sort === "created" && p.dir === "asc" ? { sort: null, page: 1 } : { sort: "created", dir: "asc", page: 1 })}`,
          }}
        />
        </RequestPeek>
      )}
    </ListScreen>
  );
}
