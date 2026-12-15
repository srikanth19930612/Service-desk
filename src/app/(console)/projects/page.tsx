import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import type { Prisma } from "@/generated/prisma/client";
import { LayoutList, List, Settings, X } from "lucide-react";
import { CustomViewBuilder } from "@/components/custom-view-builder";
import { CustomViewList } from "@/components/custom-view-list";
import { favouriteMenu } from "@/components/favourite-star";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, rowIconLink, TaskRing, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { Badge, cx, Input, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { customViewState } from "@/lib/custom-view-page";
import { db } from "@/lib/db";
import { customViewKey } from "@/lib/favourite-views";
import { favouriteStateFor } from "@/lib/favourite-views-store";
import { LIVE_MILESTONE, LIVE_TASK } from "@/lib/projects/trash";
import { listColumnsFor } from "@/lib/list-columns-store";
import { listDensityFor, listRefreshFor } from "@/lib/list-refresh-store";
import { fieldColumns, fieldOf, fieldSorts, fieldText, type ListFieldDef } from "@/lib/list-fields";
import { fieldSortIds, listFieldDefs } from "@/lib/list-fields-store";
import { inIdOrder, orderFor, pageSizeOf, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { projectFeeds } from "@/lib/projects/feeds";
import { DEFAULT_PROJECT_VIEW, isProjectView, PROJECT_SORTS, PROJECT_VIEWS, projectViewOrder, projectViewWhere, type ProjectView } from "@/lib/projects/list";
import { projectProgress, projectWhereFor } from "@/lib/projects/service";
import { trashDays } from "@/lib/retention";
import { isProjectComputedSort, projectActualFigures } from "@/lib/projects/sort";
import { loggedTime, projectSortIds } from "@/lib/projects/sort-ids";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { saveCustomViewAction } from "../custom-view-actions";
import { bulkProjectAction } from "./actions";

/** The bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "project-bulk";

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "—");
const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");

/** What each List view column needs loaded (Created by is looked up separately: it has no relation). */
const COLUMN_INCLUDE: Record<string, Prisma.ProjectInclude> = {
  status: { status: { select: { name: true, color: true, statusType: true } } },
  priority: { priority: { select: { name: true, color: true } } },
  owner: { owner: { select: { name: true } } },
  requester: { requester: { select: { name: true } } },
  department: { department: { select: { name: true } } },
  site: { site: { select: { name: true } } },
  type: { type: { select: { name: true } } },
  template: { template: { select: { name: true } } },
  // Phase 190: milestones in the trash, and their tasks, are not counted.
  milestones: { milestones: { where: LIVE_MILESTONE, select: { done: true } } },
  tasks: { tasks: { where: LIVE_TASK, select: { percent: true, estimatedHours: true, status: true } } },
  percent: { tasks: { where: LIVE_TASK, select: { percent: true, estimatedHours: true, status: true } } },
  // The days-late note under the schedule end needs the status type.
  scheduleEnd: { status: { select: { name: true, color: true, statusType: true } } },
};
const CARD_INCLUDE = {
  status: { select: { name: true, color: true, statusType: true } },
  priority: { select: { name: true, color: true } },
  owner: { select: { name: true } },
  tasks: { where: LIVE_TASK, select: { percent: true, estimatedHours: true, status: true } },
  milestones: { where: LIVE_MILESTONE, select: { done: true } },
} satisfies Prisma.ProjectInclude;

export default async function ProjectsPage({ searchParams }: PageProps<"/projects">) {
  const user = await requireUser();
  const scope = projectWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  // A custom view (saved, or applied without saving) is the view: every project the person may
  // see, filtered by its conditions; the trash stays out of it.
  const cvs = await customViewState("projects", user.id, sp);
  const custom = cvs.active;
  const canDelete = can(user, "projects", "delete");
  const asked: ProjectView = isProjectView(sp.view) ? sp.view : DEFAULT_PROJECT_VIEW;
  const view: ProjectView = custom ? "all" : asked === "trash" && !canDelete ? DEFAULT_PROJECT_VIEW : asked;
  const trash = view === "trash";
  const viewKeep: Record<string, string> = custom ? cvs.keep : { view };
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const page = pageNumber(sp.page);
  // Cards (the reference's Template view) unless the List view's table is asked for.
  const table = sp.layout === "table";
  const size = pageSizeOf(sp.size);
  // Phase 215: the record's additional fields are sort columns and List view columns too.
  const fieldDefs = await listFieldDefs("projects");
  const sorts = { ...PROJECT_SORTS, ...fieldSorts(fieldDefs) };
  const sort: string | null = sortKeyOf(sorts, sp.sort);
  const own = sortKeyOf(PROJECT_SORTS, sort);
  const field = sort ? fieldOf(fieldDefs, sort) : undefined;
  const dir = sortDirOf(sp.dir) ?? "desc";
  const feedsOpen = sp.feeds === "1" && !trash;
  const feedQ = typeof sp.feedq === "string" ? sp.feedq.slice(0, 100) : "";

  const canCreate = can(user, "projects", "create");
  const canImport = can(user, "admin.data", "manage");
  const deleteScope = projectWhereFor(user, "delete");
  const editScope = projectWhereFor(user, "edit");
  // The normal scope hides deleted projects; the trash shows them within the delete scope.
  const base: Prisma.ProjectWhereInput = trash ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = trailingRecordNumber(q);
  const search: Prisma.ProjectWhereInput = q
    ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] }
    : {};
  const viewWhere = custom ? (cvs.where as Prisma.ProjectWhereInput) : projectViewWhere(view, { userId: user.id });
  const where: Prisma.ProjectWhereInput = { AND: [base, viewWhere, search] };
  // Phase 211: people, pick lists, % completed, actual hours and actual cost are sorted per project
  // (projectSortIds); every other column by the database.
  const computed = own && isProjectComputedSort(own) ? own : null;
  const orderBy = (own && !computed ? orderFor(PROJECT_SORTS[own], dir) : projectViewOrder()) as Prisma.ProjectOrderByWithRelationInput[];
  const columns = table ? await listColumnsFor(user.id, "projects", fieldColumns(fieldDefs)) : [];
  const [refreshEvery, density] = await Promise.all([listRefreshFor(user.id, "projects"), listDensityFor(user.id, "projects")]);
  const include: Prisma.ProjectInclude = table ? Object.assign({}, ...columns.map((c) => COLUMN_INCLUDE[c.key] ?? {})) : CARD_INCLUDE;
  // A worked-out sort pages through its ids (the view's newest PROJECT_SORT_CANDIDATES at most).
  const sortedIds = field ? await fieldSortIds("projects", where, field, dir) : computed ? await projectSortIds(where, computed, dir) : null;
  const pageIds = sortedIds?.slice((page - 1) * size, page * size) ?? [];
  const [rows, total, settings, templates] = await Promise.all([
    sortedIds
      ? db.project.findMany({ where: { id: { in: pageIds } }, include }).then((found) => inIdOrder(pageIds, found))
      : db.project.findMany({ where, orderBy, take: size, skip: (page - 1) * size, include }),
    sortedIds ? sortedIds.length : db.project.count({ where }),
    getSetting("operations"),
    canCreate && !trash ? db.projectTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
  ]);
  const ids = rows.map((r) => r.id);
  const creatorIds = [...new Set(rows.map((r) => r.createdById).filter((id): id is string => Boolean(id)))];
  const needCreators = !table || columns.some((c) => c.key === "createdBy");
  const [creators, editable] = await Promise.all([
    needCreators && creatorIds.length ? db.user.findMany({ where: { id: { in: creatorIds } }, select: { id: true, name: true } }) : [],
    // The gear (edit) shows only on projects the person may edit.
    editScope && !trash && ids.length ? db.project.findMany({ where: { AND: [editScope, { id: { in: ids } }] }, select: { id: true } }) : [],
  ]);
  const creatorName = new Map(creators.map((u) => [u.id, u.name]));
  // Phase 211: the Actual cost and Actual hours columns of the page's rows.
  const logged = table && columns.some((c) => c.key === "actualCost" || c.key === "actualHours") ? await loggedTime(ids) : null;
  const canEdit = new Set(editable.map((r) => r.id));
  const feeds = feedsOpen ? await projectFeeds(user, { q: feedQ }) : [];

  const keep = { ...viewKeep, ...(q ? { q } : {}), ...(table ? { layout: "table" } : {}), ...(size !== 25 ? { size: String(size) } : {}), ...(sort ? { sort, dir } : {}) };
  const qs = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, String(v));
    }
    return `?${p}`;
  };
  const here = qs({ page: page > 1 ? page : null });
  const listKeep = { ...viewKeep, layout: table ? "table" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" };
  const prefix = settings.projectPrefix;
  const now = new Date();
  // Delete, and Restore and Delete in the trash: all need the delete permission.
  const bulk = canDelete;
  // Phase 189: when a trashed project went to the trash (unknown for one trashed before then).
  const deletedTime = (row: { deletedAt?: Date | null }) => (row.deletedAt ? formatDateTime(row.deletedAt) : "—");

  const late = (p: { endDate: Date | null; status?: { statusType: string } | null }) =>
    p.endDate && p.endDate < now && p.status && p.status.statusType !== "COMPLETED" ? (
      <span className="ml-1 text-xs text-red-700">({Math.ceil((now.getTime() - p.endDate.getTime()) / 86_400_000)} days late)</span>
    ) : null;
  // Phase 218: the person's favourite views and the view search in the view menu.
  const viewLinks = (Object.keys(PROJECT_VIEWS) as ProjectView[])
    .filter((v) => v !== "trash" || canDelete)
    .map((v) => ({ key: v, label: PROJECT_VIEWS[v], href: `/projects${qs({ view: v, saved: null, cv: null, page: null })}` }));
  const cvHref = (id: string, edit?: boolean) => `/projects${qs({ saved: id, cv: null, view: null, page: null, ...(edit ? { edit: "1" } : {}) })}`;
  const { keys: favKeys, pinned } = await favouriteStateFor(user.id, "projects");
  const fav = favouriteMenu(
    "projects",
    favKeys,
    viewLinks,
    cvs.views.map((v) => ({ id: v.id, name: v.name, href: cvHref(v.id) })),
    custom ? (cvs.saved ? customViewKey(cvs.saved.id) : undefined) : view,
    pinned,
  );

  return (
    <>
      <ListScreen
        selector={
          <div className="flex items-center gap-1">
            <ViewSelector
              title={custom ? (cvs.saved?.name ?? "Custom view") : PROJECT_VIEWS[view]}
              label="Project views"
              current={custom ? undefined : view}
              views={viewLinks}
              search={fav.search}
              favourites={fav.favourites}
              star={fav.star}
              saved={<CustomViewList module="projects" views={cvs.views} current={cvs.saved?.id} hrefFor={cvHref} favourites={favKeys} />}
            />
            <CustomViewBuilder
              key={`${JSON.stringify(cvs.keep)}${cvs.editing ? "-edit" : ""}`}
              module="projects"
              fields={cvs.fields}
              initial={{
                // Editing keeps the name; otherwise the open view's conditions are a start for a new one.
                name: cvs.editing ? (cvs.saved?.name ?? "") : "",
                criteria: cvs.criteria ?? { match: "all", conditions: [] },
                isPublic: cvs.editing ? Boolean(cvs.saved?.isPublic) : true,
              }}
              keep={{ layout: table ? "table" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" }}
              action={saveCustomViewAction.bind(null, "projects", cvs.editing ? (cvs.saved?.id ?? null) : null)}
              open={cvs.editing}
              editing={cvs.editing}
            />
            {fav.quickLinks}
          </div>
        }
        right={
          <>
            {trash ? null : (
              <>
                <Link href="/projects/gantt" className={listToolButton}>
                  Gantt view
                </Link>
                <Link href="/projects/resources" className={listToolButton}>
                  Resources
                </Link>
                <Link href={`/projects${feedsOpen ? qs({ page: page > 1 ? page : null }) : qs({ feeds: "1", page: page > 1 ? page : null })}`} className={listToolButton} aria-expanded={feedsOpen}>
                  Project feeds
                </Link>
              </>
            )}
            <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
              <Link href={`/projects${qs({ layout: "table", page: null })}`} aria-current={table ? "page" : undefined} title="List view" className={layoutLink(table)}>
                <List className="h-4 w-4" aria-hidden />
                <span className="sr-only">List view</span>
              </Link>
              <Link href={`/projects${qs({ layout: null, page: null })}`} aria-current={!table ? "page" : undefined} title="Template view" className={layoutLink(!table)}>
                <LayoutList className="h-4 w-4" aria-hidden />
                <span className="sr-only">Template view</span>
              </Link>
            </nav>
          </>
        }
        toolbar={
          <>
            <ToolbarSearch label="Search projects" value={q} keep={listKeep} />
            {canCreate && !trash ? <NewSplitButton href="/projects/new" label="New project" templates={templates} templateHref={(id) => `/projects/new?template=${encodeURIComponent(id)}`} /> : null}
            {bulk && trash ? (
              <>
                <button type="submit" form={FORM} name="op" value="restore" className={listToolButton}>
                  Restore
                </button>
                {/* Phase 189: for good, as the reference's trash has it. */}
                <button type="submit" form={FORM} name="op" value="purge" aria-label="Delete the selected projects for good" className={listToolButton}>
                  Delete
                </button>
              </>
            ) : null}
            {bulk && !trash ? (
              <button type="submit" form={FORM} name="op" value="trash" className={listToolButton}>
                Delete
              </button>
            ) : null}
            {canImport && !trash ? (
              <Link href="/admin/import?module=projects" className={listToolButton}>
                Import projects
              </Link>
            ) : null}
          </>
        }
        paging={<Paging total={total} page={page} size={size} hrefFor={(n) => `/projects${qs({ page: n })}`} />}
        tools={
          <>
            {table ? <ListColumnsMenu list="projects" shown={columns} extra={fieldColumns(fieldDefs)} /> : null}
            <TableSettings action="/projects" sorts={sorts} sort={sort} dir={dir} size={size} keep={{ ...viewKeep, q, layout: table ? "table" : "" }} defaultOrder="The view's order (soonest schedule end first)" refresh={{ list: "projects", minutes: refreshEvery }} density={density} />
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
        {trash ? (
          <p className="mx-4 mt-3 text-[0.8667rem] text-sd-muted md:mx-6">Projects in the trash will be deleted automatically after {await trashDays()} days.</p>
        ) : null}
        {bulk ? (
          <BulkForm
            id={FORM}
            action={bulkProjectAction}
            confirm={{
              trash: "Delete the selected projects?",
              purge: "Delete the selected projects for good, with their milestones, tasks, files and the time logged on them? This cannot be undone.",
            }}
          />
        ) : null}
        {table ? (
          <Table flush compact={density === "compact"} head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all projects" /> : "", "Project ID", "Title", ...columns.map((c) => c.label), ...(trash ? ["Deleted time"] : [])]} empty="No projects here.">
            {rows.map((raw) => {
              const p = raw as unknown as ProjectRow;
              const ref = `${prefix}${p.number}`;
              return (
                <tr key={p.id}>
                  <Td className="w-[1%]">{bulk ? <input type="checkbox" form={FORM} name="ids" value={p.id} aria-label={`Select ${ref}`} className="h-4 w-4 accent-indigo-600" /> : null}</Td>
                  {/* Phase 193: a trashed project's page is gone, so the trash shows its number and title as plain text. */}
                  <Td className="whitespace-nowrap font-mono text-[0.8125rem] text-sd-ref">
                    {trash ? (
                      ref
                    ) : (
                      <Link href={`/projects/${p.id}`} className="hover:text-indigo-700">
                        {ref}
                      </Link>
                    )}
                  </Td>
                  <Td className="min-w-[14rem]">
                    {trash ? (
                      <span className="font-semibold text-sd-title">{p.title}</span>
                    ) : (
                      <Link href={`/projects/${p.id}`} className="font-semibold text-sd-title hover:text-indigo-700">
                        {p.title}
                      </Link>
                    )}
                  </Td>
                  {columns.map((col) => (
                    <Td key={col.key} className="whitespace-nowrap">
                      {projectCell(col.key, p, { creator: p.createdById ? (creatorName.get(p.createdById) ?? null) : null, late: late(p), logged: logged?.get(p.id), fields: fieldDefs })}
                    </Td>
                  ))}
                  {trash ? <Td className="whitespace-nowrap">{deletedTime(raw)}</Td> : null}
                </tr>
              );
            })}
          </Table>
        ) : (
          <Table flush compact={density === "compact"} head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all projects" /> : "", "Projects", "Milestones", "Tasks", "Project code", "Schedule end", ...(trash ? ["Deleted time"] : [])]} empty="No projects here.">
            {rows.map((raw) => {
              const p = raw as unknown as CardRow;
              const ref = `${prefix}${p.number}`;
              const done = p.tasks.filter((t) => t.status === "COMPLETED").length;
              return (
                <tr key={p.id}>
                  <Td className="w-[1%] whitespace-nowrap">
                    <div className="flex items-center gap-1">
                      {bulk ? <input type="checkbox" form={FORM} name="ids" value={p.id} aria-label={`Select ${ref}`} className="mr-1 h-4 w-4 accent-indigo-600" /> : null}
                      {canEdit.has(p.id) ? (
                        <Link href={`/projects/${p.id}/edit`} aria-label={`Edit ${ref}`} title="Edit" className={rowIconLink}>
                          <Settings className="h-4 w-4" aria-hidden />
                        </Link>
                      ) : null}
                    </div>
                  </Td>
                  {/* From md up, w-full with max-w-0 gives the record column the free width and truncates its meta line; phones scroll sideways. */}
                  <Td className="w-full md:max-w-0">
                    <RecordCell
                      icon={<ModuleIcon module="project" />}
                      reference={ref}
                      title={p.title}
                      href={trash ? undefined : `/projects/${p.id}`}
                      meta={[
                        { label: "Status", value: <Badge color={p.status.color ?? "#64748b"}>{p.status.name}</Badge> },
                        { label: "Priority", value: p.priority ? <Badge color={p.priority.color} shape="square">{p.priority.name}</Badge> : "-" },
                        { label: "Project manager", value: p.owner?.name ?? "-" },
                        { label: "Created by", value: (p.createdById && creatorName.get(p.createdById)) || "-" },
                      ]}
                    />
                  </Td>
                  <Td className="w-32 whitespace-nowrap tabular-nums text-[0.8667rem]">{milestoneText(p.milestones)}</Td>
                  <Td className="w-44 py-2">
                    <TaskRing percent={projectProgress(p.tasks)} done={done} total={p.tasks.length} />
                  </Td>
                  <Td className="w-36 whitespace-nowrap text-[0.8667rem]">{p.code || "-"}</Td>
                  <Td className="w-44 whitespace-nowrap text-[0.8667rem]">
                    {day(p.endDate)}
                    {late(p)}
                  </Td>
                  {trash ? <Td className="w-44 whitespace-nowrap text-[0.8667rem]">{deletedTime(raw)}</Td> : null}
                </tr>
              );
            })}
          </Table>
        )}
      </ListScreen>
      {feedsOpen ? (
        <aside aria-label="Project feeds" className="fixed inset-y-0 right-0 z-40 flex w-full max-w-sm flex-col border-l border-sd-border bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-sd-border px-4 py-3">
            <h2 className="text-[0.9333rem] font-semibold text-sd-title">Project feeds</h2>
            <Link href={`/projects${here}`} title="Close" className="inline-flex h-[2rem] w-[2rem] items-center justify-center rounded text-sd-muted hover:bg-slate-100">
              <X className="h-4 w-4" aria-hidden />
              <span className="sr-only">Close project feeds</span>
            </Link>
          </div>
          <form action="/projects" role="search" className="border-b border-sd-border px-4 py-2">
            {/* The list's view, search, layout and settings stay as they were. */}
            {Object.entries(keep).map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
            {page > 1 ? <input type="hidden" name="page" value={page} /> : null}
            <input type="hidden" name="feeds" value="1" />
            <Input name="feedq" defaultValue={feedQ} placeholder="Search by project" aria-label="Search project feeds" />
          </form>
          <ol className="flex-1 divide-y divide-slate-100 overflow-y-auto">
            {feeds.length ? null : <li className="px-4 py-6 text-center text-[0.8667rem] text-sd-muted">Nothing has happened in these projects yet.</li>}
            {feeds.map((f) => (
              <li key={f.id} className="flex gap-3 px-4 py-3 text-[0.8667rem]">
                <span
                  className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-xs font-bold ${f.deleted ? "bg-red-50 text-red-600" : "bg-green-50 text-green-700"}`}
                  aria-hidden
                >
                  {f.deleted ? "−" : "+"}
                </span>
                <div className="min-w-0">
                  <p className="font-semibold text-sd-title">{f.title}</p>
                  {f.detail ? <p className="text-sd-text">{f.detail}</p> : null}
                  <p className="text-sd-text">
                    {f.milestone ? <>In milestone {f.milestone.title} of project </> : <>In project </>}
                    <Link href={f.milestone ? `/projects/${f.project.id}/milestones/${f.milestone.id}` : `/projects/${f.project.id}`} className="text-indigo-700 hover:underline">
                      {f.project.title}
                    </Link>
                  </p>
                  <p className="text-xs text-sd-muted">
                    by {f.by} on {formatDateTime(f.at)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      ) : null}
    </>
  );
}

type Named = { name: string } | null;
type Colored = { name: string; color: string | null } | null;
type TaskShape = { percent: number; estimatedHours: number | null; status: string };
type CardRow = {
  id: string;
  number: number;
  title: string;
  code: string | null;
  endDate: Date | null;
  createdById: string | null;
  status: { name: string; color: string | null; statusType: string };
  priority: Colored;
  owner: Named;
  tasks: TaskShape[];
  milestones: { done: boolean }[];
};
type ProjectRow = {
  id: string;
  customFields: unknown;
  number: number;
  title: string;
  code: string | null;
  startDate: Date | null;
  endDate: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  projectedEnd: Date | null;
  estimatedHours: number | null;
  estimatedCost: { toString(): string } | null;
  percentComplete: number | null;
  actualCost: { toString(): string } | null;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  status?: { name: string; color: string | null; statusType: string };
  priority?: Colored;
  tasks?: TaskShape[];
  milestones?: { done: boolean }[];
} & Partial<Record<"owner" | "requester" | "department" | "site" | "type" | "template", Named>>;

const dash = <span className="text-slate-400">—</span>;
const when = (d: Date | null) => (d ? formatDateTime(d) : dash);

/** "17% (1/6)": milestones reached of the project's milestones, as the reference shows them. */
function milestoneText(ms: { done: boolean }[]) {
  if (!ms.length) return "-";
  const reached = ms.filter((m) => m.done).length;
  return `${Math.round((reached / ms.length) * 100)}% (${reached}/${ms.length})`;
}

/** One List view cell. */
function projectCell(key: string, p: ProjectRow, extra: { creator: string | null; late: ReactNode; logged?: { entries: number; minutes: number; cost: number }; fields: ListFieldDef[] }): ReactNode {
  // Phase 215: an additional field, as the project's page shows it.
  const field = fieldOf(extra.fields, key);
  if (field) return fieldText(field, p.customFields) || dash;
  switch (key) {
    // Phase 211: as the project's page shows them (none logged: nothing).
    case "actualCost": {
      const { cost } = projectActualFigures(p, extra.logged);
      return cost !== null ? cost.toFixed(2) : dash;
    }
    case "actualHours": {
      const { hours } = projectActualFigures(p, extra.logged);
      return hours !== null ? `${hours} h` : dash;
    }
    case "status":
      return p.status ? <Badge color={p.status.color ?? "#64748b"}>{p.status.name}</Badge> : dash;
    case "priority":
      return p.priority ? (
        <Badge color={p.priority.color} shape="square">
          {p.priority.name}
        </Badge>
      ) : (
        dash
      );
    case "code":
      return p.code || dash;
    case "percent":
      // The figure entered by hand, else the tasks' progress.
      return `${p.percentComplete ?? projectProgress(p.tasks ?? [])}%`;
    case "milestones":
      return milestoneText(p.milestones ?? []);
    case "tasks": {
      const tasks = p.tasks ?? [];
      return <TaskRing percent={projectProgress(tasks)} done={tasks.filter((t) => t.status === "COMPLETED").length} total={tasks.length} />;
    }
    case "scheduleStart":
      return p.startDate ? day(p.startDate) : dash;
    case "scheduleEnd":
      return p.endDate ? (
        <>
          {day(p.endDate)}
          {extra.late}
        </>
      ) : (
        dash
      );
    case "actualStart":
      return p.actualStart ? day(p.actualStart) : dash;
    case "actualEnd":
      return p.actualEnd ? day(p.actualEnd) : dash;
    case "projectedEnd":
      return p.projectedEnd ? day(p.projectedEnd) : dash;
    case "estimatedHours":
      return p.estimatedHours ?? dash;
    case "estimatedCost":
      return p.estimatedCost !== null ? p.estimatedCost.toString() : dash;
    case "createdBy":
      return extra.creator ?? dash;
    case "created":
      return when(p.createdAt);
    case "updated":
      return when(p.updatedAt);
    default: {
      const v = p[key as "owner"];
      return v?.name ?? (key === "owner" ? <span className="text-sd-muted">Unassigned</span> : dash);
    }
  }
}
