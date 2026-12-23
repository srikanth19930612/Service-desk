import Link from "next/link";
import { PersonFilterNote } from "@/components/person-filter-note";
import { ColumnFilterNote } from "@/components/column-filter-note";
import { RowNoteLink } from "@/components/row-note-link";
import { columnFilterOf } from "@/lib/column-filter";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { CustomViewBuilder } from "@/components/custom-view-builder";
import { CustomViewList } from "@/components/custom-view-list";
import { favouriteMenu } from "@/components/favourite-star";
import { ListCloseMenu } from "@/components/list-close-menu";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { RecordBoard } from "@/components/record-board";
import { CalendarDays, ChevronDown, LayoutList, List, Network, Settings, SquareKanban } from "lucide-react";
import { ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, rowIconLink, TaskRing, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { Badge, cx, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { CHANGE_SORTS, CHANGE_VIEWS, changeViewOrder, changePersonWhere, changeViewWhere, isChangeView, type ChangeView } from "@/lib/changes/list";
import { changeWhereFor } from "@/lib/changes/scope";
import { customViewState } from "@/lib/custom-view-page";
import { CHANGE_STAGE_ICON, CHANGE_STAGE_LABEL, CHANGE_STAGES, type ChangeStageKey } from "@/lib/changes/stages";
import { db } from "@/lib/db";
import { customViewKey } from "@/lib/favourite-views";
import { favouriteStateFor } from "@/lib/favourite-views-store";
import { listColumnsFor } from "@/lib/list-columns-store";
import { listDensityFor, listRefreshFor } from "@/lib/list-refresh-store";
import { fieldColumns, fieldOf, fieldSorts, fieldText, type ListFieldDef } from "@/lib/list-fields";
import { fieldSortIds, listFieldDefs } from "@/lib/list-fields-store";
import { inIdOrder, orderFor, pageSizeOf, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { approvalLabel, isChangeComputedSort, isStageDateSort, maintenanceLabel, stageDate } from "@/lib/changes/sort";
import { approvedChangeIds, changeSortIds, maintenanceChangeIds } from "@/lib/changes/sort-ids";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { saveCustomViewAction } from "../custom-view-actions";
import { bulkChangeAction } from "./actions";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";

/** The bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "changes-bulk";
const CHANGE_STAGE_KEYS = CHANGE_STAGES.map((s) => s.key);

const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
const assignSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

/** What each List view column needs loaded. */
const COLUMN_INCLUDE: Record<string, Prisma.ChangeInclude> = {
  owner: { owner: { select: { name: true } } },
  category: { category: { select: { name: true } } },
  priority: { priority: { select: { name: true, color: true } } },
  changeType: { changeType: { select: { name: true, color: true } } },
  status: { status: { select: { name: true } } },
  workflow: { workflow: { select: { name: true } } },
  requester: { requester: { select: { name: true } } },
  manager: { manager: { select: { name: true } } },
  group: { group: { select: { name: true } } },
  site: { site: { select: { name: true } } },
  risk: { risk: { select: { name: true, color: true } } },
  impact: { impact: { select: { name: true } } },
  urgency: { urgency: { select: { name: true } } },
  template: { template: { select: { name: true } } },
  // Phase 208.
  closureCode: { closureCode: { select: { name: true } } },
  item: { item: { select: { name: true } } },
  reason: { reason: { select: { name: true } } },
  subCategory: { subCategory: { select: { name: true } } },
  ...Object.fromEntries(
    ["uatScheduledStart", "uatScheduledEnd", "uatActualStart", "uatActualEnd", "releaseActualStart", "releaseActualEnd"].map((k) => [
      k,
      { stageSchedules: { where: { stage: { in: ["uat", "release"] } }, select: { stage: true, scheduledStart: true, scheduledEnd: true, actualStart: true, actualEnd: true } } },
    ]),
  ),
};

export default async function ChangesPage({ searchParams }: PageProps<"/changes">) {
  const user = await requireUser();
  const scope = changeWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  const now = new Date();
  // A custom view (saved, or applied without saving) is the view: it starts from every change the
  // person may see, as the reference's custom views do; the trash stays out of it.
  const cvs = await customViewState("changes", user.id, sp, now);
  const custom = cvs.active;
  const view: ChangeView = custom ? "all" : isChangeView(sp.view) ? sp.view : "open";
  const viewKeep: Record<string, string> = custom ? cvs.keep : { view };
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  // Phase 302: ?person= narrows the list to one person's records (Setup > Users' "Still with this person").
  const person = typeof sp.person === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(sp.person) ? sp.person : null;
  const personName = person ? ((await db.user.findUnique({ where: { id: person }, select: { name: true } }))?.name ?? null) : null;
  const page = pageNumber(sp.page);
  // Cards (the reference's Template view) unless the List view's table or the board is asked for.
  const board = sp.layout === "board" && view !== "trash";
  const table = !board && sp.layout === "table";
  // Phase 409: one stage of the view, as a board column's "See all N in the list" asks; the board itself shows them all.
  const stage = board ? null : columnFilterOf(CHANGE_STAGE_KEYS, sp.stage);
  const size = pageSizeOf(sp.size);
  // Phase 215: the change's additional fields are sort columns and List view columns too.
  const fieldDefs = await listFieldDefs("changes");
  const sorts = { ...CHANGE_SORTS, ...fieldSorts(fieldDefs) };
  const sort: string | null = sortKeyOf(sorts, sp.sort);
  const own = sortKeyOf(CHANGE_SORTS, sort);
  const field = sort ? fieldOf(fieldDefs, sort) : undefined;
  const dir = sortDirOf(sp.dir) ?? "desc";

  const deleteScope = changeWhereFor(user, "delete");
  const editScope = changeWhereFor(user, "edit");
  const canDelete = Boolean(deleteScope);
  const canCreate = can(user, "changes", "create");
  // Pick up and Assign change who works on a change, so they need the assign permission too.
  const canAssign = Boolean(editScope) && can(user, "changes", "assign");
  const canClose = Boolean(editScope) && can(user, "changes", "close");
  const bulk = !board && (view === "trash" ? canDelete : canDelete || canAssign || canClose);
  const base: Prisma.ChangeWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = trailingRecordNumber(q);
  const search: Prisma.ChangeWhereInput = q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] } : {};
  const viewWhere = custom
    ? (cvs.where as Prisma.ChangeWhereInput)
    : changeViewWhere(view, { userId: user.id, now, maintenanceIds: view === "maintenance" ? await maintenanceChangeIds() : [] });
  const where: Prisma.ChangeWhereInput = { AND: [base, viewWhere, search, ...(person ? [changePersonWhere(person)] : []), ...(stage ? [{ stage }] : [])] };
  // Phase 208: pick lists, people, stage, approval, maintenance and the stages' own dates are sorted
  // per change (changeSortIds); every other column by the database.
  const computed = own && isChangeComputedSort(own) ? own : null;
  const orderBy = (own && !computed ? orderFor(CHANGE_SORTS[own], dir) : changeViewOrder(view)) as Prisma.ChangeOrderByWithRelationInput[];
  const columns = table ? await listColumnsFor(user.id, "changes", fieldColumns(fieldDefs)) : [];
  const [refreshEvery, density] = await Promise.all([listRefreshFor(user.id, "changes"), listDensityFor(user.id, "changes")]);
  const include: Prisma.ChangeInclude = table
    ? Object.assign({}, ...columns.map((c) => COLUMN_INCLUDE[c.key] ?? {}))
    : {
        changeType: { select: { name: true, color: true } },
        status: { select: { name: true } },
        priority: { select: { name: true, color: true } },
        template: { select: { name: true } },
        workflow: { select: { name: true } },
        tasks: { select: { status: true } },
        // Phase 409: how many notes each has, for the row's note icon.
        _count: { select: { notes: true } },
      };
  // A worked-out sort pages through its ids (the view's newest CHANGE_SORT_CANDIDATES at most).
  const sortedIds = board ? null : field ? await fieldSortIds("changes", where, field, dir) : computed ? await changeSortIds(where, computed, dir) : null;
  const pageIds = sortedIds?.slice((page - 1) * size, page * size) ?? [];
  const [rows, total, settings, templates, people, closureCodes] = await Promise.all([
    sortedIds
      ? db.change.findMany({ where: { id: { in: pageIds } }, include }).then((found) => inIdOrder(pageIds, found))
      : db.change.findMany({ where, orderBy, take: size, skip: (page - 1) * size, include }),
    sortedIds ? sortedIds.length : db.change.count({ where }),
    getSetting("itsm"),
    canCreate ? db.changeTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    bulk && canAssign && view !== "trash"
      ? Promise.all([
          db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
          db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        ])
      : null,
    bulk && canClose && view !== "trash" ? db.changeClosureCode.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  // The gear (edit) shows only on open rows the person may edit.
  const editable = new Set(
    editScope && view !== "trash" && rows.length
      ? (await db.change.findMany({ where: { AND: [editScope, { completedAt: null, id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)
      : [],
  );
  // Phase 208: the Approval status and Maintenance columns of the page's rows.
  const shown = new Set(columns.map((c) => c.key));
  const cellCtx: CellContext = {
    approved: shown.has("approval") && rows.length ? await approvedChangeIds({ id: { in: rows.map((r) => r.id) } }) : new Set(),
    maintenance: shown.has("maintenance") && rows.length ? new Set(await maintenanceChangeIds()) : new Set(),
    fields: fieldDefs,
  };
  const keep = { ...viewKeep, ...(q ? { q } : {}), ...(board ? { layout: "board" } : table ? { layout: "table" } : {}), ...(size !== 25 ? { size: String(size) } : {}), ...(sort ? { sort, dir } : {}), ...(person ? { person } : {}), ...(stage ? { stage } : {}) };
  const qs = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, String(v));
    }
    return `?${p}`;
  };
  const prefix = settings.changePrefix;
  const showBulk = bulk && !board;
  // Phase 218: the person's favourite views and the view search in the view menu.
  const viewLinks = (Object.keys(CHANGE_VIEWS) as ChangeView[])
    .filter((v) => v !== "trash" || deleteScope)
    .map((v) => ({ key: v, label: CHANGE_VIEWS[v], href: `/changes${qs({ view: v, saved: null, cv: null, page: null })}` }));
  const cvHref = (id: string, edit?: boolean) => `/changes${qs({ saved: id, cv: null, view: null, page: null, ...(edit ? { edit: "1" } : {}) })}`;
  const { keys: favKeys, pinned } = await favouriteStateFor(user.id, "changes");
  const fav = favouriteMenu(
    "changes",
    favKeys,
    viewLinks,
    cvs.views.map((v) => ({ id: v.id, name: v.name, href: cvHref(v.id) })),
    custom ? (cvs.saved ? customViewKey(cvs.saved.id) : undefined) : view,
    pinned,
  );

  return (
    <ListScreen
      above={
        person || stage ? (
          <>
            {person ? <PersonFilterNote name={personName} what="the changes owned or managed by" clearHref={qs({ person: null, page: null })} /> : null}
            {stage ? <ColumnFilterNote what="the changes in the stage" value={CHANGE_STAGE_LABEL[stage] ?? stage} clearHref={`/changes${qs({ stage: null, page: null })}`} /> : null}
          </>
        ) : undefined
      }
      selector={
        <div className="flex items-center gap-1">
          <ViewSelector
            title={custom ? (cvs.saved?.name ?? "Custom view") : CHANGE_VIEWS[view]}
            label="Change views"
            current={custom ? undefined : view}
            views={viewLinks}
            search={fav.search}
            favourites={fav.favourites}
            star={fav.star}
            saved={<CustomViewList module="changes" views={cvs.views} current={cvs.saved?.id} hrefFor={cvHref} favourites={favKeys} />}
          />
          <CustomViewBuilder
            key={`${JSON.stringify(cvs.keep)}${cvs.editing ? "-edit" : ""}`}
            module="changes"
            fields={cvs.fields}
            initial={{
              // Editing keeps the name; otherwise the open view's conditions are a start for a new one.
              name: cvs.editing ? (cvs.saved?.name ?? "") : "",
              criteria: cvs.criteria ?? { match: "all", conditions: [] },
              isPublic: cvs.editing ? Boolean(cvs.saved?.isPublic) : true,
            }}
            keep={{ layout: board ? "board" : table ? "table" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" }}
            action={saveCustomViewAction.bind(null, "changes", cvs.editing ? (cvs.saved?.id ?? null) : null)}
            open={cvs.editing}
            editing={cvs.editing}
          />
          {fav.quickLinks}
        </div>
      }
      right={
        <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={`/changes${qs({ layout: "table", page: null })}`} aria-current={table ? "page" : undefined} title="List view" className={layoutLink(table)}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List view</span>
          </Link>
          <Link href={`/changes${qs({ layout: null, page: null })}`} aria-current={!board && !table ? "page" : undefined} title="Template view" className={layoutLink(!board && !table)}>
            <LayoutList className="h-4 w-4" aria-hidden />
            <span className="sr-only">Template view</span>
          </Link>
          <Link href={`/changes${qs({ layout: "board", stage: null, page: null })}`} aria-current={board ? "page" : undefined} title="Board view" className={layoutLink(board)}>
            <SquareKanban className="h-4 w-4" aria-hidden />
            <span className="sr-only">Board</span>
          </Link>
          <Link href="/changes/calendar" title="Calendar" className={layoutLink(false)}>
            <CalendarDays className="h-4 w-4" aria-hidden />
            <span className="sr-only">Calendar</span>
          </Link>
        </nav>
      }
      toolbar={
        <>
          <ToolbarSearch label="Search changes" value={q} keep={{ ...viewKeep, layout: board ? "board" : table ? "table" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "", stage: stage ?? "" }} />
          {canCreate ? (
            <NewSplitButton
              href="/changes/new"
              label="New change"
              templates={templates}
              templateHref={(id) => `/changes/new?template=${encodeURIComponent(id)}`}
              templatesLabel="New change from a template"
            />
          ) : null}
          {bulk && view === "trash" ? (
            <button type="submit" form={FORM} name="op" value="restore" className={listToolButton}>
              Restore
            </button>
          ) : null}
          {bulk && view !== "trash" && canDelete ? (
            <button type="submit" form={FORM} name="op" value="trash" className={listToolButton}>
              Delete
            </button>
          ) : null}
          {bulk && view !== "trash" && canAssign ? (
            <>
              <button type="submit" form={FORM} name="op" value="pickup" className={listToolButton}>
                Pick up
              </button>
              <details className="relative">
                <summary className={cx(listToolButton, "cursor-pointer list-none")}>
                  Assign
                  <ChevronDown className="h-3 w-3" aria-hidden />
                </summary>
                <div className="absolute left-0 top-full z-30 mt-1 w-72 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg">
                  <label className="block text-[0.8rem] text-sd-muted">
                    Change owner
                    <select form={FORM} name="ownerId" defaultValue="" className={assignSelect}>
                      <option value="">Keep as it is</option>
                      <option value="none">No owner</option>
                      {people?.[0].map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-[0.8rem] text-sd-muted">
                    Group
                    <select form={FORM} name="groupId" defaultValue="" className={assignSelect}>
                      <option value="">Keep as it is</option>
                      <option value="none">No group</option>
                      {people?.[1].map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" form={FORM} name="op" value="assign" className={listToolButton}>
                    Assign
                  </button>
                </div>
              </details>
            </>
          ) : null}
          {bulk && view !== "trash" && canClose ? <ListCloseMenu form={FORM} noun="change" closeStage="Close" codes={closureCodes} /> : null}
        </>
      }
      paging={!board ? <Paging total={total} page={page} size={size} hrefFor={(n) => `/changes${qs({ page: n })}`} /> : null}
      tools={
        !board ? (
          <>
            {table ? <ListColumnsMenu list="changes" shown={columns} extra={fieldColumns(fieldDefs)} /> : null}
            <TableSettings
              action="/changes"
              sorts={sorts}
              sort={sort}
              dir={dir}
              size={size}
              keep={{ ...viewKeep, q, layout: table ? "table" : "", stage: stage ?? "" }}
              defaultOrder={view === "upcoming" ? "The view's order (soonest first)" : "The view's order (newest first)"}
              refresh={{ list: "changes", minutes: refreshEvery }} density={density}
            />
          </>
        ) : null
      }
    >
      {cvs.missing || cvs.dropped ? (
        <p role="status" className="mx-4 mt-3 rounded-md bg-amber-50 px-3 py-2 text-[0.8667rem] text-amber-900 md:mx-6">
          {cvs.missing
            ? "That view is no longer available: it was deleted, or it is someone else's private view."
            : `${cvs.dropped === 1 ? "One condition of this view no longer applies and is" : `${cvs.dropped} conditions of this view no longer apply and are`} left out.`}
        </p>
      ) : null}
      {board ? (
        <div className="p-4 md:p-6">
          <p className="mb-2 text-xs text-slate-500">Changes move between stages from their own page, where each stage&apos;s tasks and approvals are checked.</p>
          <RecordBoard label="Changes by stage" columns={await changeColumns(where, prefix, (s) => `/changes${qs({ layout: null, stage: s, page: null })}`)} />
        </div>
      ) : (
        <>
          {showBulk ? <BulkForm id={FORM} action={bulkChangeAction} confirm={{ trash: "Move the selected changes to the trash?" }} /> : null}
          {table ? (
            <Table
              flush compact={density === "compact"}
              head={[showBulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all changes" /> : "", "Change ID", "Title", ...columns.map((c) => c.label)]}
              empty="No changes here."
            >
              {rows.map((c) => {
                const ref = `${prefix}${c.number}`;
                return (
                  <tr key={c.id}>
                    <Td className="w-[1%]">{showBulk ? <input type="checkbox" form={FORM} name="ids" value={c.id} aria-label={`Select ${ref}`} className="h-4 w-4 accent-indigo-600" /> : null}</Td>
                    <Td className="whitespace-nowrap font-mono text-[0.8125rem] text-sd-ref">
                      <Link href={`/changes/${c.number}`} className="hover:text-indigo-700">
                        {ref}
                      </Link>
                    </Td>
                    <Td className="min-w-[14rem]">
                      <Link href={`/changes/${c.number}`} className="font-semibold text-sd-title hover:text-indigo-700">
                        {c.title}
                      </Link>
                    </Td>
                    {columns.map((col) => (
                      <Td key={col.key} className="whitespace-nowrap">
                        {changeCell(col.key, c as unknown as ChangeRow, cellCtx)}
                      </Td>
                    ))}
                  </tr>
                );
              })}
            </Table>
          ) : (
            <Table flush compact={density === "compact"} head={[showBulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all changes" /> : "", "Changes", "Status", "Tasks"]} empty="No changes here.">
              {rows.map((raw) => {
                const c = raw as unknown as CardRow;
                const ref = `${prefix}${c.number}`;
                const done = c.tasks.filter((t) => t.status === "COMPLETED").length;
                const StageIcon = CHANGE_STAGE_ICON[c.stage as ChangeStageKey] ?? CHANGE_STAGE_ICON.submission;
                return (
                  <tr key={c.id}>
                    <Td className="w-[1%] whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        {showBulk ? <input type="checkbox" form={FORM} name="ids" value={c.id} aria-label={`Select ${ref}`} className="mr-1 h-4 w-4 accent-indigo-600" /> : null}
                        {editable.has(c.id) ? (
                          <Link href={`/changes/${c.number}/edit`} aria-label={`Edit ${ref}`} title="Edit" className={rowIconLink}>
                            <Settings className="h-4 w-4" aria-hidden />
                          </Link>
                        ) : null}
                        <RowNoteLink href={`/changes/${c.number}?tab=notes`} reference={ref} count={c._count.notes} />
                        <Link href={`/changes/${c.number}?tab=links`} aria-label={`Associations of ${ref}`} title="Associations" className={rowIconLink}>
                          <Network className="h-4 w-4" aria-hidden />
                        </Link>
                      </div>
                    </Td>
                    {/* From md up, w-full with max-w-0 gives the record column the free width and truncates its meta line; phones scroll sideways. */}
                    <Td className="w-full md:max-w-0">
                      <RecordCell
                        icon={<ModuleIcon module="change" />}
                        reference={ref}
                        title={c.title}
                        href={`/changes/${c.number}`}
                        meta={[
                          { label: "Priority", value: c.priority ? <Badge color={c.priority.color} shape="square">{c.priority.name}</Badge> : "-" },
                          { label: "Change type", value: c.changeType ? <Badge color={c.changeType.color} shape="square">{c.changeType.name}</Badge> : "-" },
                          { label: "Template", value: c.template?.name ?? "-" },
                          { label: "Workflow", value: c.workflow.name },
                        ]}
                      />
                    </Td>
                    <Td className="w-48">
                      <div className="text-[0.8667rem] text-sd-text">{c.status.name}</div>
                      <div className="mt-1 flex items-center gap-1 text-[0.8rem] text-sd-muted">
                        <StageIcon className="h-3 w-3 shrink-0" aria-hidden />
                        <span>{CHANGE_STAGE_LABEL[c.stage] ?? c.stage}</span>
                      </div>
                    </Td>
                    <Td className="w-44 py-2">
                      <TaskRing done={done} total={c.tasks.length} />
                    </Td>
                  </tr>
                );
              })}
            </Table>
          )}
        </>
      )}
    </ListScreen>
  );
}

type Named = { name: string } | null;
type CardRow = {
  id: string;
  number: number;
  title: string;
  stage: string;
  status: { name: string };
  priority: { name: string; color: string | null } | null;
  changeType: { name: string; color: string | null } | null;
  template: Named;
  workflow: { name: string };
  tasks: { status: string }[];
  _count: { notes: number };
};
type ChangeRow = {
  id: string;
  customFields: unknown;
  stage: string;
  createdAt: Date;
  completedAt: Date | null;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  nextReviewAt: Date | null;
  retrospective: boolean;
  priority?: { name: string; color: string | null } | null;
  changeType?: { name: string; color: string | null } | null;
  risk?: { name: string; color: string | null } | null;
  stageSchedules?: { stage: string; scheduledStart: Date | null; scheduledEnd: Date | null; actualStart: Date | null; actualEnd: Date | null }[];
} & Partial<Record<"owner" | "category" | "status" | "workflow" | "requester" | "manager" | "group" | "site" | "impact" | "urgency" | "template" | "closureCode" | "item" | "reason" | "subCategory", Named>>;
type CellContext = { approved: Set<string>; maintenance: Set<string>; fields: ListFieldDef[] };

const dash = <span className="text-slate-400">—</span>;
const when = (d: Date | null) => (d ? formatDateTime(d) : dash);

/** One List view cell. */
function changeCell(key: string, c: ChangeRow, ctx: CellContext): ReactNode {
  // Phase 215: an additional field, as the change's page shows it.
  const field = fieldOf(ctx.fields, key);
  if (field) return fieldText(field, c.customFields) || dash;
  if (isStageDateSort(key)) return when(stageDate(c, key));
  switch (key) {
    // Phase 208.
    case "approval":
      return approvalLabel(ctx.approved.has(c.id));
    case "maintenance":
      return maintenanceLabel(ctx.maintenance.has(c.id));
    case "nextReview":
      return when(c.nextReviewAt);
    case "retrospective":
      return c.retrospective ? "Yes" : "No";
    case "priority":
    case "changeType":
    case "risk": {
      const v = c[key];
      return v ? (
        <Badge color={v.color} shape="square">
          {v.name}
        </Badge>
      ) : (
        dash
      );
    }
    case "stage":
      return CHANGE_STAGE_LABEL[c.stage] ?? c.stage;
    case "scheduledStart":
      return when(c.scheduledStart);
    case "scheduledEnd":
      return when(c.scheduledEnd);
    case "created":
      return when(c.createdAt);
    case "completed":
      return when(c.completedAt);
    default: {
      const v = c[key as "owner"];
      return v?.name ?? (key === "owner" ? <span className="text-sd-muted">Unassigned</span> : dash);
    }
  }
}

const PER_COLUMN = 25;

/** Board columns: one per stage, with the changes in it. */
async function changeColumns(where: Prisma.ChangeWhereInput, prefix: string, more: (stage: string) => string) {
  const counts = await db.change.groupBy({ by: ["stage"], where, _count: { _all: true } });
  const countOf = (s: string) => counts.find((c) => c.stage === s)?._count._all ?? 0;
  return Promise.all(
    CHANGE_STAGES.filter((s) => s.key !== "close" || countOf(s.key) > 0).map(async (s) => {
      const rows = await db.change.findMany({
        where: { AND: [where, { stage: s.key }] },
        orderBy: { createdAt: "desc" },
        take: PER_COLUMN,
        include: { status: { select: { name: true } }, risk: { select: { name: true, color: true } }, owner: { select: { name: true } } },
      });
      return {
        key: s.key,
        label: s.label,
        count: countOf(s.key),
        moreHref: more(s.key),
        cards: rows.map((c) => ({
          id: c.id,
          ref: `${prefix}${c.number}`,
          title: c.title,
          href: `/changes/${c.number}`,
          meta: [c.status.name, c.owner?.name, c.scheduledStart ? `starts ${formatDateTime(c.scheduledStart)}` : ""].filter(Boolean).join(" · "),
          color: c.risk?.color,
          colorLabel: c.risk ? `Risk: ${c.risk.name}` : undefined,
        })),
      };
    }),
  );
}
