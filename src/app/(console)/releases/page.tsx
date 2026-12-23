import Link from "next/link";
import { PersonFilterNote } from "@/components/person-filter-note";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { CalendarDays, ChevronDown, LayoutList, List, Network, Settings } from "lucide-react";
import { RowNoteLink } from "@/components/row-note-link";
import type { Prisma } from "@/generated/prisma/client";
import { CustomViewBuilder } from "@/components/custom-view-builder";
import { CustomViewList } from "@/components/custom-view-list";
import { favouriteMenu } from "@/components/favourite-star";
import { ListCloseMenu } from "@/components/list-close-menu";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, rowIconLink, TaskRing, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { Badge, Table, Td, cx } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { customViewState } from "@/lib/custom-view-page";
import { db } from "@/lib/db";
import { customViewKey } from "@/lib/favourite-views";
import { favouriteStateFor } from "@/lib/favourite-views-store";
import { listColumnsFor } from "@/lib/list-columns-store";
import { RowColoursMenu } from "@/components/row-colours-menu";
import { colourApplies, colourColumnsOf, colourStyle, releaseColourValue, ROW_COLOUR_LISTS, rowColour } from "@/lib/row-colours";
import { rowColoursFor } from "@/lib/row-colours-store";
import { colourValuesFor } from "@/lib/row-colours-values";
import { listDensityFor, listRefreshFor } from "@/lib/list-refresh-store";
import { fieldColumns, fieldOf, fieldSorts, fieldText, type ListFieldDef } from "@/lib/list-fields";
import { fieldSortIds, listFieldDefs } from "@/lib/list-fields-store";
import { inIdOrder, orderFor, pageSizeOf, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { isReleaseView, RELEASE_SORTS, RELEASE_VIEWS, releaseViewOrder, releasePersonWhere, releaseViewWhere, type ReleaseView } from "@/lib/releases/list";
import { releaseWhereFor } from "@/lib/releases/scope";
import { isReleaseComputedSort, linkedReleaseLabel } from "@/lib/releases/sort";
import { linkedReleases, releaseSortIds } from "@/lib/releases/sort-ids";
import { RELEASE_STAGE_ICON, RELEASE_STAGE_LABEL, type ReleaseStageKey } from "@/lib/releases/stages";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { saveCustomViewAction } from "../custom-view-actions";
import { bulkReleaseAction } from "./actions";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";

/** The bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "releases-bulk";

const assignSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";
const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-sd-muted hover:bg-slate-50");

/** What each List view column needs loaded. */
const COLUMN_INCLUDE: Record<string, Prisma.ReleaseInclude> = {
  type: { type: { select: { name: true } } },
  status: { status: { select: { name: true } } },
  priority: { priority: { select: { name: true, color: true } } },
  engineer: { engineer: { select: { name: true } } },
  manager: { manager: { select: { name: true } } },
  requester: { requester: { select: { name: true } } },
  category: { category: { select: { name: true } } },
  group: { group: { select: { name: true } } },
  site: { site: { select: { name: true } } },
  risk: { risk: { select: { name: true, color: true } } },
  impact: { impact: { select: { name: true } } },
  urgency: { urgency: { select: { name: true } } },
  template: { template: { select: { name: true } } },
  // Phase 209 (Linked release is read per page: linkedReleases).
  closureCode: { closureCode: { select: { name: true } } },
  item: { item: { select: { name: true } } },
  reason: { reason: { select: { name: true } } },
  subCategory: { subCategory: { select: { name: true } } },
  tasks: { tasks: { select: { status: true } } },
};

export default async function ReleasesPage({ searchParams }: PageProps<"/releases">) {
  const user = await requireUser();
  const scope = releaseWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  // A custom view (saved, or applied without saving) is the view: every release the person may
  // see, filtered by its conditions; the trash stays out of it.
  const cvs = await customViewState("releases", user.id, sp);
  const custom = cvs.active;
  const view: ReleaseView = custom ? "all" : isReleaseView(sp.view) ? sp.view : "open";
  const viewKeep: Record<string, string> = custom ? cvs.keep : { view };
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  // Phase 302: ?person= narrows the list to one person's records (Setup > Users' "Still with this person").
  const person = typeof sp.person === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(sp.person) ? sp.person : null;
  const personName = person ? ((await db.user.findUnique({ where: { id: person }, select: { name: true } }))?.name ?? null) : null;
  const page = pageNumber(sp.page);
  // Cards (the reference's Template view) unless the List view's table is asked for.
  const table = sp.layout === "table";
  const size = pageSizeOf(sp.size);
  // Phase 215: the record's additional fields are sort columns and List view columns too.
  const fieldDefs = await listFieldDefs("releases");
  const sorts = { ...RELEASE_SORTS, ...fieldSorts(fieldDefs) };
  const sort: string | null = sortKeyOf(sorts, sp.sort);
  const own = sortKeyOf(RELEASE_SORTS, sort);
  const field = sort ? fieldOf(fieldDefs, sort) : undefined;
  const dir = sortDirOf(sp.dir) ?? "desc";
  const deleteScope = releaseWhereFor(user, "delete");
  const editScope = releaseWhereFor(user, "edit");
  const canDelete = Boolean(deleteScope);
  const canCreate = can(user, "releases", "create");
  // Pick up and Assign change who works on a release, so they need the assign permission too.
  const canAssign = Boolean(editScope) && can(user, "releases", "assign");
  const canClose = Boolean(editScope) && can(user, "releases", "close");
  const bulk = view === "trash" ? canDelete : canDelete || canAssign || canClose;
  const base: Prisma.ReleaseWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = trailingRecordNumber(q);
  const search: Prisma.ReleaseWhereInput = q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] } : {};
  const viewWhere = custom ? (cvs.where as Prisma.ReleaseWhereInput) : releaseViewWhere(view, { userId: user.id });
  const where: Prisma.ReleaseWhereInput = { AND: [base, viewWhere, search, ...(person ? [releasePersonWhere(person)] : [])] };
  // Phase 209: people, pick lists and stage are sorted per release (releaseSortIds); every other
  // column by the database.
  const computed = own && isReleaseComputedSort(own) ? own : null;
  const orderBy = (own && !computed ? orderFor(RELEASE_SORTS[own], dir) : releaseViewOrder(view)) as Prisma.ReleaseOrderByWithRelationInput[];
  const columns = table ? await listColumnsFor(user.id, "releases", fieldColumns(fieldDefs)) : [];
  const [refreshEvery, density] = await Promise.all([listRefreshFor(user.id, "releases"), listDensityFor(user.id, "releases")]);
  // Phase 232: the person's row colours (by stage, type, priority, impact, template or risk), in both views.
  const [colours, colourValues] = await Promise.all([rowColoursFor(user.id, "releases"), colourValuesFor("releases")]);
  /** A row's cell style for the columns `keys` stand for (none when the colour is off or elsewhere). */
  const tintFor = (r: Parameters<typeof releaseColourValue>[0]) => {
    const colour = rowColour(colours, releaseColourValue(r, colours.by), table ? "list" : "template");
    return { colour, style: (...keys: string[]) => (colour && keys.some((k) => colourApplies(colours, k)) ? colourStyle(colour, colours.opacity) : undefined) };
  };
  const include: Prisma.ReleaseInclude = table
    ? Object.assign({}, ...columns.map((c) => COLUMN_INCLUDE[c.key] ?? {}))
    : {
        status: { select: { name: true } },
        priority: { select: { name: true, color: true } },
        type: { select: { name: true } },
        category: { select: { name: true } },
        engineer: { select: { name: true } },
        tasks: { select: { status: true } },
        // Phase 409: how many notes each has, for the row's note icon.
        _count: { select: { notes: true } },
      };
  // A worked-out sort pages through its ids (the view's newest RELEASE_SORT_CANDIDATES at most).
  const sortedIds = field ? await fieldSortIds("releases", where, field, dir) : computed ? await releaseSortIds(where, computed, dir) : null;
  const pageIds = sortedIds?.slice((page - 1) * size, page * size) ?? [];
  const [rows, total, settings, templates, technicians, closureCodes] = await Promise.all([
    sortedIds
      ? db.release.findMany({ where: { id: { in: pageIds } }, include }).then((found) => inIdOrder(pageIds, found))
      : db.release.findMany({ where, orderBy, take: size, skip: (page - 1) * size, include }),
    sortedIds ? sortedIds.length : db.release.count({ where }),
    getSetting("itsm"),
    canCreate ? db.releaseTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    bulk && canAssign && view !== "trash" ? db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    bulk && canClose && view !== "trash" ? db.releaseClosureCode.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  // The gear (edit) shows only on open rows the person may edit.
  const editable = new Set(
    editScope && view !== "trash" && rows.length
      ? (await db.release.findMany({ where: { AND: [editScope, { completedAt: null, id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)
      : [],
  );
  const prefix = settings.releasePrefix;
  // Phase 209: the Linked release column of the page's rows.
  const cellCtx: CellContext = {
    prefix,
    linked: table && columns.some((c) => c.key === "linked") ? await linkedReleases(scope, rows) : new Map(),
    fields: fieldDefs,
  };
  const keep = { ...viewKeep, ...(q ? { q } : {}), ...(table ? { layout: "table" } : {}), ...(size !== 25 ? { size: String(size) } : {}), ...(sort ? { sort, dir } : {}), ...(person ? { person } : {}) };
  const qs = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, String(v));
    }
    return `?${p}`;
  };
  const personSelect = (name: string, label: string, none: string) => (
    <label className="block text-[0.8rem] text-sd-muted">
      {label}
      <select form={FORM} name={name} defaultValue="" className={assignSelect}>
        <option value="">Keep as it is</option>
        <option value="none">{none}</option>
        {technicians.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
  // Phase 218: the person's favourite views and the view search in the view menu.
  const viewLinks = (Object.keys(RELEASE_VIEWS) as ReleaseView[])
    .filter((v) => v !== "trash" || deleteScope)
    .map((v) => ({ key: v, label: RELEASE_VIEWS[v], href: `/releases${qs({ view: v, saved: null, cv: null, page: null })}` }));
  const cvHref = (id: string, edit?: boolean) => `/releases${qs({ saved: id, cv: null, view: null, page: null, ...(edit ? { edit: "1" } : {}) })}`;
  const { keys: favKeys, pinned } = await favouriteStateFor(user.id, "releases");
  const fav = favouriteMenu(
    "releases",
    favKeys,
    viewLinks,
    cvs.views.map((v) => ({ id: v.id, name: v.name, href: cvHref(v.id) })),
    custom ? (cvs.saved ? customViewKey(cvs.saved.id) : undefined) : view,
    pinned,
  );

  return (
    <ListScreen
        above={person ? <PersonFilterNote name={personName} what="the releases managed or engineered by" clearHref={qs({ person: null, page: null })} /> : undefined}
      selector={
        <div className="flex items-center gap-1">
          <ViewSelector
            title={custom ? (cvs.saved?.name ?? "Custom view") : RELEASE_VIEWS[view]}
            label="Release views"
            current={custom ? undefined : view}
            views={viewLinks}
            search={fav.search}
            favourites={fav.favourites}
            star={fav.star}
            saved={<CustomViewList module="releases" views={cvs.views} current={cvs.saved?.id} hrefFor={cvHref} favourites={favKeys} />}
          />
          <CustomViewBuilder
            key={`${JSON.stringify(cvs.keep)}${cvs.editing ? "-edit" : ""}`}
            module="releases"
            fields={cvs.fields}
            initial={{
              // Editing keeps the name; otherwise the open view's conditions are a start for a new one.
              name: cvs.editing ? (cvs.saved?.name ?? "") : "",
              criteria: cvs.criteria ?? { match: "all", conditions: [] },
              isPublic: cvs.editing ? Boolean(cvs.saved?.isPublic) : true,
            }}
            keep={{ layout: table ? "table" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" }}
            action={saveCustomViewAction.bind(null, "releases", cvs.editing ? (cvs.saved?.id ?? null) : null)}
            open={cvs.editing}
            editing={cvs.editing}
          />
          {fav.quickLinks}
        </div>
      }
      right={
        // The List view's table, the cards (Template view), or the release calendar (Phase 141); releases have no board.
        <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={`/releases${qs({ layout: "table", page: null })}`} aria-current={table ? "page" : undefined} title="List view" className={layoutLink(table)}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List view</span>
          </Link>
          <Link href={`/releases${qs({ layout: null, page: null })}`} aria-current={table ? undefined : "page"} title="Template view" className={layoutLink(!table)}>
            <LayoutList className="h-4 w-4" aria-hidden />
            <span className="sr-only">Template view</span>
          </Link>
          <Link href="/releases/calendar" title="Calendar view" className={layoutLink(false)}>
            <CalendarDays className="h-4 w-4" aria-hidden />
            <span className="sr-only">Calendar</span>
          </Link>
        </nav>
      }
      toolbar={
        <>
          <ToolbarSearch label="Search releases" value={q} keep={{ ...viewKeep, layout: table ? "table" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" }} />
          {canCreate ? (
            <NewSplitButton
              href="/releases/new"
              label="New release"
              templates={templates}
              templateHref={(id) => `/releases/new?template=${encodeURIComponent(id)}`}
              templatesLabel="New release from a template"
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
                  {personSelect("managerId", "Release manager", "No release manager")}
                  {personSelect("engineerId", "Release engineer", "No release engineer")}
                  <button type="submit" form={FORM} name="op" value="assign" className={listToolButton}>
                    Assign
                  </button>
                </div>
              </details>
            </>
          ) : null}
          {bulk && view !== "trash" && canClose ? <ListCloseMenu form={FORM} noun="release" closeStage="Closure" codes={closureCodes} /> : null}
        </>
      }
      paging={<Paging total={total} page={page} size={size} hrefFor={(n) => `/releases${qs({ page: n })}`} />}
      tools={
        <>
          {table ? <ListColumnsMenu list="releases" shown={columns} extra={fieldColumns(fieldDefs)} /> : null}
          <RowColoursMenu list="releases" prefs={colours} fields={ROW_COLOUR_LISTS.releases} values={colourValues} columns={colourColumnsOf("releases")} />
          <TableSettings
            action="/releases"
            sorts={sorts}
            sort={sort}
            dir={dir}
            size={size}
            keep={{ ...viewKeep, q, layout: table ? "table" : "" }}
            defaultOrder={view === "scheduled" ? "The view's order (soonest first)" : "The view's order (newest first)"}
            refresh={{ list: "releases", minutes: refreshEvery }} density={density}
          />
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
      {bulk ? <BulkForm id={FORM} action={bulkReleaseAction} confirm={{ trash: "Move the selected releases to the trash?" }} /> : null}
      {table ? (
        <Table flush compact={density === "compact"} head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all releases" /> : "", "Release ID", "Title", ...columns.map((c) => c.label)]} empty="No releases here.">
          {rows.map((r) => {
            const ref = `${prefix}${r.number}`;
            const tint = tintFor(r);
            return (
              <tr key={r.id} data-colour={tint.colour ?? undefined}>
                <Td className="w-[1%]" style={tint.style("select")}>
                  {bulk ? <input type="checkbox" form={FORM} name="ids" value={r.id} aria-label={`Select ${ref}`} className="h-4 w-4 accent-indigo-600" /> : null}
                </Td>
                <Td className="whitespace-nowrap font-mono text-[0.8125rem] text-sd-ref" style={tint.style("ref")}>
                  <Link href={`/releases/${r.number}`} className="hover:text-indigo-700">
                    {ref}
                  </Link>
                </Td>
                <Td className="min-w-[14rem]" style={tint.style("title")}>
                  <Link href={`/releases/${r.number}`} className="font-semibold text-sd-title hover:text-indigo-700">
                    {r.title}
                  </Link>
                </Td>
                {columns.map((col) => (
                  <Td key={col.key} className="whitespace-nowrap" style={tint.style(col.key)}>
                    {releaseCell(col.key, r as unknown as ReleaseRow, cellCtx)}
                  </Td>
                ))}
              </tr>
            );
          })}
        </Table>
      ) : (
        <Table flush compact={density === "compact"} head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all releases" /> : "", "Release", "Status", "Release engineer", "Tasks"]} empty="No releases here.">
          {rows.map((raw) => {
            const r = raw as unknown as CardRow;
            const ref = `${prefix}${r.number}`;
            const done = r.tasks.filter((t) => t.status === "COMPLETED").length;
            const StageIcon = RELEASE_STAGE_ICON[r.stage as ReleaseStageKey] ?? RELEASE_STAGE_ICON.submission;
            const tint = tintFor(raw);
            return (
              <tr key={r.id} data-colour={tint.colour ?? undefined}>
                <Td className="w-[1%] whitespace-nowrap" style={tint.style("select", "actions")}>
                  <div className="flex items-center gap-1">
                    {bulk ? <input type="checkbox" form={FORM} name="ids" value={r.id} aria-label={`Select ${ref}`} className="mr-1 h-4 w-4 accent-indigo-600" /> : null}
                    {editable.has(r.id) ? (
                      <Link href={`/releases/${r.number}/edit`} aria-label={`Edit ${ref}`} title="Edit" className={rowIconLink}>
                        <Settings className="h-4 w-4" aria-hidden />
                      </Link>
                    ) : null}
                    <RowNoteLink href={`/releases/${r.number}?tab=notes`} reference={ref} count={r._count.notes} />
                    <Link href={`/releases/${r.number}?tab=changes`} aria-label={`Associations of ${ref}`} title="Associations" className={rowIconLink}>
                      <Network className="h-4 w-4" aria-hidden />
                    </Link>
                  </div>
                </Td>
                {/* From md up, w-full with max-w-0 gives the record column the free width and truncates its meta line; phones scroll sideways. */}
                <Td className="w-full md:max-w-0" style={tint.style("ref", "title")}>
                  <RecordCell
                    icon={<ModuleIcon module="release" />}
                    reference={ref}
                    title={r.title}
                    href={`/releases/${r.number}`}
                    meta={[
                      { label: "Priority", value: r.priority ? <Badge color={r.priority.color} shape="square">{r.priority.name}</Badge> : "-" },
                      { label: "Type", value: r.type?.name ?? "-" },
                      { label: "Scheduled end", value: r.scheduledEnd ? formatDateTime(r.scheduledEnd) : "-" },
                      { label: "Category", value: r.category?.name ?? "-" },
                    ]}
                  />
                </Td>
                <Td className="w-48" style={tint.style("status", "stage")}>
                  <div className="text-[0.8667rem] text-sd-text">{r.status.name} /</div>
                  <div className="mt-1 flex items-center gap-1 text-[0.8rem] text-sd-muted">
                    <StageIcon className="h-3 w-3 shrink-0" aria-hidden />
                    <span>{RELEASE_STAGE_LABEL[r.stage] ?? r.stage}</span>
                  </div>
                </Td>
                <Td className="w-48 text-[0.8667rem] text-sd-text" style={tint.style("engineer")}>
                  {r.engineer?.name ?? "-"}
                </Td>
                <Td className="w-44 py-2" style={tint.style("tasks")}>
                  <TaskRing done={done} total={r.tasks.length} />
                </Td>
              </tr>
            );
          })}
        </Table>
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
  scheduledEnd: Date | null;
  status: { name: string };
  priority: { name: string; color: string | null } | null;
  type: Named;
  category: Named;
  engineer: Named;
  tasks: { status: string }[];
  _count: { notes: number };
};
type ReleaseRow = {
  id: string;
  customFields: unknown;
  stage: string;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
  scheduledStart: Date | null;
  scheduledEnd: Date | null;
  priority?: { name: string; color: string | null } | null;
  risk?: { name: string; color: string | null } | null;
  tasks?: { status: string }[];
} & Partial<
  Record<"type" | "status" | "engineer" | "manager" | "requester" | "category" | "group" | "site" | "impact" | "urgency" | "template" | "closureCode" | "item" | "reason" | "subCategory", Named>
>;
type CellContext = { prefix: string; linked: Map<string, { parent: number | null; subs: number }>; fields: ListFieldDef[] };

const dash = <span className="text-slate-400">—</span>;
const when = (d: Date | null) => (d ? formatDateTime(d) : dash);

/** One List view cell. */
function releaseCell(key: string, r: ReleaseRow, ctx: CellContext): ReactNode {
  // Phase 215: an additional field, as the release's page shows it.
  const field = fieldOf(ctx.fields, key);
  if (field) return fieldText(field, r.customFields) || dash;
  switch (key) {
    // Phase 209.
    case "updated":
      return when(r.updatedAt);
    case "linked":
      return linkedReleaseLabel(ctx.linked.get(r.id), ctx.prefix) ?? dash;
    case "tasks": {
      const tasks = r.tasks ?? [];
      return <TaskRing done={tasks.filter((t) => t.status === "COMPLETED").length} total={tasks.length} />;
    }
    case "priority":
    case "risk": {
      const v = r[key];
      return v ? (
        <Badge color={v.color} shape="square">
          {v.name}
        </Badge>
      ) : (
        dash
      );
    }
    case "stage":
      return RELEASE_STAGE_LABEL[r.stage] ?? r.stage;
    case "scheduledStart":
      return when(r.scheduledStart);
    case "scheduledEnd":
      return when(r.scheduledEnd);
    case "created":
      return when(r.createdAt);
    case "completed":
      return when(r.completedAt);
    default: {
      const v = r[key as "engineer"];
      return v?.name ?? (key === "engineer" ? <span className="text-sd-muted">Unassigned</span> : dash);
    }
  }
}
