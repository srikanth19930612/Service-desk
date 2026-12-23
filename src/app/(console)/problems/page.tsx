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
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { RecordBoard } from "@/components/record-board";
import { ChevronDown, LayoutList, List, Settings, SquareKanban } from "lucide-react";
import { ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, rowIconLink, TaskRing, ViewSelector } from "@/components/screens";
import { BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { Badge, cx, Table, Td } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { customViewState } from "@/lib/custom-view-page";
import { db } from "@/lib/db";
import { customViewKey } from "@/lib/favourite-views";
import { favouriteStateFor } from "@/lib/favourite-views-store";
import { listColumnsFor } from "@/lib/list-columns-store";
import { RowColoursMenu } from "@/components/row-colours-menu";
import { colourApplies, colourColumnsOf, colourStyle, problemColourValue, ROW_COLOUR_LISTS, rowColour } from "@/lib/row-colours";
import { rowColoursFor } from "@/lib/row-colours-store";
import { colourValuesFor } from "@/lib/row-colours-values";
import { listDensityFor, listRefreshFor } from "@/lib/list-refresh-store";
import { fieldColumns, fieldOf, fieldSorts, fieldText, type ListFieldDef } from "@/lib/list-fields";
import { fieldSortIds, listFieldDefs } from "@/lib/list-fields-store";
import { changeWhereFor } from "@/lib/changes/scope";
import { inIdOrder, orderFor, pageSizeOf, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { PROBLEM_APPROVAL_LABEL, PROBLEM_STATUS_LABEL, PROBLEM_STATUSES, type ProblemStatusKey } from "@/lib/problems/labels";
import { COMPLETED_STATUSES, isProblemView, PROBLEM_SORTS, PROBLEM_VIEWS, problemViewOrder, problemPersonWhere, problemViewWhere, type ProblemView } from "@/lib/problems/list";
import { problemWhereFor } from "@/lib/problems/scope";
import { isProblemComputedSort } from "@/lib/problems/sort";
import { problemLinkCounts, problemSortIds } from "@/lib/problems/sort-ids";
import { requestWhereFor } from "@/lib/requests/scope";
import { pageNumber, trailingRecordNumber } from "@/lib/record-number";
import { getSetting } from "@/lib/settings";
import { formatDateTime } from "@/lib/time";
import { saveCustomViewAction } from "../custom-view-actions";
import { bulkProblemAction, moveProblemAction } from "./actions";

/** The bulk form the toolbar buttons and row checkboxes belong to. */
const FORM = "problems-bulk";

const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
const assignSelect = "mt-1 block h-[1.7333rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8rem] text-sd-text focus:border-indigo-500 focus:outline-none";

/** What each List view column needs loaded. */
const COLUMN_INCLUDE: Record<string, Prisma.ProblemInclude> = {
  reportedBy: { reportedBy: { select: { name: true } } },
  technician: { technician: { select: { name: true } } },
  category: { category: { select: { name: true } } },
  priority: { priority: { select: { name: true, color: true } } },
  closureCode: { closureCode: { select: { name: true } } },
  group: { group: { select: { name: true } } },
  impact: { impact: { select: { name: true } } },
  item: { item: { select: { name: true } } },
  lifeCycle: { lifeCycle: { select: { name: true } } },
  site: { site: { select: { name: true } } },
  subCategory: { subCategory: { select: { name: true } } },
  template: { template: { select: { name: true } } },
  urgency: { urgency: { select: { name: true } } },
  // Phase 210 (Changes and Requests are counted per page: problemLinkCounts).
  tasks: { tasks: { select: { status: true } } },
};

export default async function ProblemsPage({ searchParams }: PageProps<"/problems">) {
  const user = await requireUser();
  const scope = problemWhereFor(user, "view");
  if (!scope) redirect("/forbidden");
  const sp = await searchParams;
  // A custom view (saved, or applied without saving) is the view: every problem the person may
  // see, filtered by its conditions; the trash stays out of it.
  const cvs = await customViewState("problems", user.id, sp);
  const custom = cvs.active;
  const view: ProblemView = custom ? "all" : isProblemView(sp.view) ? sp.view : "open";
  const viewKeep: Record<string, string> = custom ? cvs.keep : { view };
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  // Phase 302: ?person= narrows the list to one person's records (Setup > Users' "Still with this person").
  const person = typeof sp.person === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(sp.person) ? sp.person : null;
  const personName = person ? ((await db.user.findUnique({ where: { id: person }, select: { name: true } }))?.name ?? null) : null;
  const page = pageNumber(sp.page);
  // Cards (the reference's Template view) unless the List view's table or the board is asked
  // for; `layout=list` (older links) is the cards too.
  const board = sp.layout === "board" && view !== "trash";
  const table = !board && sp.layout === "table";
  // Phase 409: one status of the view, as a board column's "See all N in the list" asks; the board itself shows them all.
  const status = board ? null : columnFilterOf(PROBLEM_STATUSES, sp.status);
  const size = pageSizeOf(sp.size);
  // Phase 215: the problem's additional fields are sort columns and List view columns too.
  const fieldDefs = await listFieldDefs("problems");
  const sorts = { ...PROBLEM_SORTS, ...fieldSorts(fieldDefs) };
  const sort: string | null = sortKeyOf(sorts, sp.sort);
  const own = sortKeyOf(PROBLEM_SORTS, sort);
  const field = sort ? fieldOf(fieldDefs, sort) : undefined;
  const dir = sortDirOf(sp.dir) ?? "desc";

  const deleteScope = problemWhereFor(user, "delete");
  const editScope = problemWhereFor(user, "edit");
  const canDelete = Boolean(deleteScope);
  const canCreate = can(user, "problems", "create");
  // Pick up and Assign need the assign permission on top of the edit scope, as on the record page.
  const canAssign = Boolean(editScope) && can(user, "problems", "assign");
  const bulk = !board && (view === "trash" ? canDelete : canDelete || canAssign);
  // The normal scopes hide deleted rows; the trash shows them within the delete scope.
  const base: Prisma.ProblemWhereInput = view === "trash" ? (deleteScope ? { ...deleteScope, isDeleted: true } : { id: "-" }) : scope;
  const num = trailingRecordNumber(q);
  const search: Prisma.ProblemWhereInput = q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, ...(num ? [{ number: num }] : [])] } : {};
  const viewWhere = custom ? (cvs.where as Prisma.ProblemWhereInput) : problemViewWhere(view, { userId: user.id });
  const where: Prisma.ProblemWhereInput = { AND: [base, viewWhere, search, ...(person ? [problemPersonWhere(person)] : []), ...(status ? [{ status }] : [])] };
  // Phase 210: people, pick lists, status and approval status are sorted per problem
  // (problemSortIds); the dates, ID and title by the database.
  const computed = own && isProblemComputedSort(own) ? own : null;
  const orderBy = (own && !computed ? orderFor(PROBLEM_SORTS[own], dir) : problemViewOrder()) as Prisma.ProblemOrderByWithRelationInput[];
  const columns = table ? await listColumnsFor(user.id, "problems", fieldColumns(fieldDefs)) : [];
  const [refreshEvery, density] = await Promise.all([listRefreshFor(user.id, "problems"), listDensityFor(user.id, "problems")]);
  // Phase 232: the person's row colours (by status, priority or category), in both views.
  const [colours, colourValues] = await Promise.all([rowColoursFor(user.id, "problems"), board ? null : colourValuesFor("problems")]);
  /** A row's cell style for the columns `keys` stand for (none when the colour is off or elsewhere). */
  const tintFor = (p: { status: string; priorityId: string | null; categoryId: string | null }) => {
    const colour = rowColour(colours, problemColourValue(p, colours.by), table ? "list" : "template");
    return { colour, style: (...keys: string[]) => (colour && keys.some((k) => colourApplies(colours, k)) ? colourStyle(colour, colours.opacity) : undefined) };
  };
  const include: Prisma.ProblemInclude = table
    ? Object.assign({}, ...columns.map((c) => COLUMN_INCLUDE[c.key] ?? {}))
    : {
        priority: { select: { name: true, color: true } },
        template: { select: { name: true } },
        reportedBy: { select: { name: true } },
        tasks: { select: { status: true } },
        // Phase 409: how many notes each has, for the row's note icon.
        _count: { select: { notes: true } },
      };
  // A worked-out sort pages through its ids (the view's newest PROBLEM_SORT_CANDIDATES at most).
  const sortedIds = board ? null : field ? await fieldSortIds("problems", where, field, dir) : computed ? await problemSortIds(where, computed, dir) : null;
  const pageIds = sortedIds?.slice((page - 1) * size, page * size) ?? [];
  const [rows, total, settings, templates, people] = await Promise.all([
    board
      ? []
      : sortedIds
        ? db.problem.findMany({ where: { id: { in: pageIds } }, include }).then((found) => inIdOrder(pageIds, found))
        : db.problem.findMany({ where, orderBy, take: size, skip: (page - 1) * size, include }),
    board ? 0 : sortedIds ? sortedIds.length : db.problem.count({ where }),
    getSetting("itsm"),
    canCreate ? db.problemTemplate.findMany({ where: { isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true } }) : [],
    bulk && canAssign && view !== "trash"
      ? Promise.all([
          db.user.findMany({ where: { userType: "TECHNICIAN", isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
          db.technicianGroup.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
        ])
      : null,
  ]);
  // The gear (edit) shows only on rows the person may edit.
  const editable = new Set(
    editScope && view !== "trash" && rows.length
      ? (await db.problem.findMany({ where: { AND: [editScope, { id: { in: rows.map((r) => r.id) } }] }, select: { id: true } })).map((r) => r.id)
      : [],
  );
  // Phase 210: the Changes and Requests columns of the page's rows.
  const shown = new Set(columns.map((c) => c.key));
  const counts =
    shown.has("changes") || shown.has("requests")
      ? await problemLinkCounts(
          rows.map((r) => r.id),
          { changes: shown.has("changes") ? changeWhereFor(user, "view") : null, requests: shown.has("requests") ? requestWhereFor(user, "view") : null },
        )
      : { changes: null, requests: null };
  const keep = { ...viewKeep, ...(q ? { q } : {}), ...(board ? { layout: "board" } : table ? { layout: "table" } : {}), ...(size !== 25 ? { size: String(size) } : {}), ...(sort ? { sort, dir } : {}), ...(person ? { person } : {}), ...(status ? { status } : {}) };
  const qs = (patch: Record<string, string | number | null>) => {
    const p = new URLSearchParams(keep);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) p.delete(k);
      else p.set(k, String(v));
    }
    return `?${p}`;
  };
  const prefix = settings.problemPrefix;
  // Phase 218: the person's favourite views and the view search in the view menu.
  const viewLinks = (Object.keys(PROBLEM_VIEWS) as ProblemView[])
    .filter((v) => v !== "trash" || canDelete)
    .map((v) => ({ key: v, label: PROBLEM_VIEWS[v], href: `/problems${qs({ view: v, saved: null, cv: null, page: null })}` }));
  const cvHref = (id: string, edit?: boolean) => `/problems${qs({ saved: id, cv: null, view: null, page: null, ...(edit ? { edit: "1" } : {}) })}`;
  const { keys: favKeys, pinned } = await favouriteStateFor(user.id, "problems");
  const fav = favouriteMenu(
    "problems",
    favKeys,
    viewLinks,
    cvs.views.map((v) => ({ id: v.id, name: v.name, href: cvHref(v.id) })),
    custom ? (cvs.saved ? customViewKey(cvs.saved.id) : undefined) : view,
    pinned,
  );

  return (
    <ListScreen
      above={
        person || status ? (
          <>
            {person ? <PersonFilterNote name={personName} what="the problems assigned to" clearHref={qs({ person: null, page: null })} /> : null}
            {status ? <ColumnFilterNote what="the problems with the status" value={PROBLEM_STATUS_LABEL[status].label} clearHref={`/problems${qs({ status: null, page: null })}`} /> : null}
          </>
        ) : undefined
      }
      selector={
        <div className="flex items-center gap-1">
          <ViewSelector
            title={custom ? (cvs.saved?.name ?? "Custom view") : PROBLEM_VIEWS[view]}
            label="Problem views"
            current={custom ? undefined : view}
            views={viewLinks}
            search={fav.search}
            favourites={fav.favourites}
            star={fav.star}
            saved={<CustomViewList module="problems" views={cvs.views} current={cvs.saved?.id} hrefFor={cvHref} favourites={favKeys} />}
          />
          <CustomViewBuilder
            key={`${JSON.stringify(cvs.keep)}${cvs.editing ? "-edit" : ""}`}
            module="problems"
            fields={cvs.fields}
            initial={{
              // Editing keeps the name; otherwise the open view's conditions are a start for a new one.
              name: cvs.editing ? (cvs.saved?.name ?? "") : "",
              criteria: cvs.criteria ?? { match: "all", conditions: [] },
              isPublic: cvs.editing ? Boolean(cvs.saved?.isPublic) : true,
            }}
            keep={{ layout: board ? "board" : table ? "table" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" }}
            action={saveCustomViewAction.bind(null, "problems", cvs.editing ? (cvs.saved?.id ?? null) : null)}
            open={cvs.editing}
            editing={cvs.editing}
          />
          {fav.quickLinks}
        </div>
      }
      right={
        <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
          <Link href={`/problems${qs({ layout: "table", page: null })}`} aria-current={table ? "page" : undefined} title="List view" className={layoutLink(table)}>
            <List className="h-4 w-4" aria-hidden />
            <span className="sr-only">List view</span>
          </Link>
          <Link href={`/problems${qs({ layout: null, page: null })}`} aria-current={!board && !table ? "page" : undefined} title="Template view" className={layoutLink(!board && !table)}>
            <LayoutList className="h-4 w-4" aria-hidden />
            <span className="sr-only">Template view</span>
          </Link>
          <Link href={`/problems${qs({ layout: "board", status: null, page: null })}`} aria-current={board ? "page" : undefined} title="Board view" className={layoutLink(board)}>
            <SquareKanban className="h-4 w-4" aria-hidden />
            <span className="sr-only">Board</span>
          </Link>
        </nav>
      }
      toolbar={
        <>
          <ToolbarSearch label="Search problems" value={q} keep={{ ...viewKeep, layout: board ? "board" : table ? "table" : "", size: size !== 25 ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "", status: status ?? "" }} />
          {canCreate ? (
            <NewSplitButton
              href="/problems/new"
              label="New problem"
              templates={templates}
              templateHref={(id) => `/problems/new?template=${encodeURIComponent(id)}`}
              templatesLabel="New problem from a template"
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
                    Technician
                    <select form={FORM} name="technicianId" defaultValue="" className={assignSelect}>
                      <option value="">Keep as it is</option>
                      <option value="none">Unassigned</option>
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
        </>
      }
      paging={!board ? <Paging total={total} page={page} size={size} hrefFor={(n) => `/problems${qs({ page: n })}`} /> : null}
      tools={
        !board ? (
          <>
            {table ? <ListColumnsMenu list="problems" shown={columns} extra={fieldColumns(fieldDefs)} /> : null}
            {colourValues ? <RowColoursMenu list="problems" prefs={colours} fields={ROW_COLOUR_LISTS.problems} values={colourValues} columns={colourColumnsOf("problems")} /> : null}
            <TableSettings action="/problems" sorts={sorts} sort={sort} dir={dir} size={size} keep={{ ...viewKeep, q, layout: table ? "table" : "", status: status ?? "" }} defaultOrder="The view's order (newest first)" refresh={{ list: "problems", minutes: refreshEvery }} density={density} />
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
          <RecordBoard
            label="Problems by status"
            columns={await problemColumns(where, prefix, (s) => `/problems${qs({ layout: null, status: s, page: null })}`)}
            move={can(user, "problems", "edit") ? { action: (id) => moveProblemAction.bind(null, id), options: PROBLEM_STATUSES.map((s) => ({ value: s, label: PROBLEM_STATUS_LABEL[s].label })) } : undefined}
          />
        </div>
      ) : (
        <>
          {bulk ? <BulkForm id={FORM} action={bulkProblemAction} confirm={{ trash: "Move the selected problems to the trash?" }} /> : null}
          {table ? (
            <Table flush compact={density === "compact"} head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all problems" /> : "", "Problem ID", "Title", ...columns.map((c) => c.label)]} empty="No problems here.">
              {rows.map((p) => {
                const ref = `${prefix}${p.number}`;
                const tint = tintFor(p);
                return (
                  <tr key={p.id} data-colour={tint.colour ?? undefined}>
                    <Td className="w-[1%]" style={tint.style("select")}>
                      {bulk ? <input type="checkbox" form={FORM} name="ids" value={p.id} aria-label={`Select ${ref}`} className="h-4 w-4 accent-indigo-600" /> : null}
                    </Td>
                    <Td className="whitespace-nowrap font-mono text-[0.8125rem] text-sd-ref" style={tint.style("ref")}>
                      <Link href={`/problems/${p.number}`} className="hover:text-indigo-700">
                        {ref}
                      </Link>
                    </Td>
                    <Td className="min-w-[14rem]" style={tint.style("title")}>
                      <Link href={`/problems/${p.number}`} className="font-semibold text-sd-title hover:text-indigo-700">
                        {p.title}
                      </Link>
                    </Td>
                    {columns.map((col) => (
                      <Td key={col.key} className="whitespace-nowrap" style={tint.style(col.key)}>
                        {problemCell(col.key, p as unknown as ProblemRow, counts, fieldDefs)}
                      </Td>
                    ))}
                  </tr>
                );
              })}
            </Table>
          ) : (
            <Table flush compact={density === "compact"} head={[bulk ? <SelectAll key="s" name="ids" form={FORM} label="Select all problems" /> : "", "Problems", "Status", "Tasks"]} empty="No problems here.">
              {rows.map((raw) => {
                const p = raw as unknown as CardRow;
                const ref = `${prefix}${p.number}`;
                const done = p.tasks.filter((t) => t.status === "COMPLETED").length;
                const tint = tintFor(raw);
                return (
                  <tr key={p.id} data-colour={tint.colour ?? undefined}>
                    <Td className="w-[1%] whitespace-nowrap" style={tint.style("select", "actions")}>
                      <div className="flex items-center gap-1">
                        {bulk ? <input type="checkbox" form={FORM} name="ids" value={p.id} aria-label={`Select ${ref}`} className="mr-1 h-4 w-4 accent-indigo-600" /> : null}
                        {editable.has(p.id) ? (
                          <Link href={`/problems/${p.number}/edit`} aria-label={`Edit ${ref}`} title="Edit" className={rowIconLink}>
                            <Settings className="h-4 w-4" aria-hidden />
                          </Link>
                        ) : null}
                        <RowNoteLink href={`/problems/${p.number}?tab=notes`} reference={ref} count={p._count.notes} />
                      </div>
                    </Td>
                    {/* From md up, w-full with max-w-0 gives the record column the free width and truncates its meta line; phones scroll sideways. */}
                    <Td className="w-full md:max-w-0" style={tint.style("ref", "title")}>
                      <RecordCell
                        icon={<ModuleIcon module="problem" />}
                        reference={ref}
                        title={p.title}
                        href={`/problems/${p.number}`}
                        extra={p.knownError ? <span className="shrink-0 whitespace-nowrap rounded bg-amber-100 px-1.5 text-[0.8rem] leading-5 text-amber-800">Known error</span> : null}
                        meta={[
                          { label: "Priority", value: p.priority ? <Badge color={p.priority.color} shape="square">{p.priority.name}</Badge> : "-" },
                          { label: "Template", value: p.template?.name ?? "-" },
                          { label: "Reported by", value: p.reportedBy?.name ?? "-" },
                        ]}
                      />
                    </Td>
                    <Td className="w-40 whitespace-nowrap text-[0.8667rem] text-sd-text" style={tint.style("status")}>
                      {PROBLEM_STATUS_LABEL[p.status].label}
                    </Td>
                    <Td className="w-44 py-2" style={tint.style("tasks")}>
                      <TaskRing done={done} total={p.tasks.length} />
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
  status: ProblemStatusKey;
  knownError: boolean;
  priority: { name: string; color: string | null } | null;
  template: Named;
  reportedBy: Named;
  tasks: { status: string }[];
  _count: { notes: number };
};
type ProblemRow = {
  id: string;
  customFields: unknown;
  status: ProblemStatusKey;
  tasks?: { status: string }[];
  approvalStatus: string;
  knownError: boolean;
  createdAt: Date;
  updatedAt: Date;
  dueAt: Date | null;
  resolvedAt: Date | null;
  closedAt: Date | null;
  priority?: { name: string; color: string | null } | null;
} & Partial<Record<"reportedBy" | "technician" | "category" | "closureCode" | "group" | "impact" | "item" | "lifeCycle" | "site" | "subCategory" | "template" | "urgency", Named>>;

const dash = <span className="text-slate-400">—</span>;
const when = (d: Date | null) => (d ? formatDateTime(d) : dash);

type LinkCounts = { changes: Map<string, number> | null; requests: Map<string, number> | null };

/** One List view cell. */
function problemCell(key: string, p: ProblemRow, counts: LinkCounts, fields: ListFieldDef[]): ReactNode {
  // Phase 215: an additional field, as the problem's page shows it.
  const field = fieldOf(fields, key);
  if (field) return fieldText(field, p.customFields) || dash;
  switch (key) {
    // Phase 210: counts of what the person may see (none without access to the module), and the task ring.
    case "changes":
    case "requests": {
      const of = counts[key];
      return of ? String(of.get(p.id) ?? 0) : dash;
    }
    case "tasks": {
      const tasks = p.tasks ?? [];
      return <TaskRing done={tasks.filter((t) => t.status === "COMPLETED").length} total={tasks.length} />;
    }
    case "priority":
      return p.priority ? (
        <Badge color={p.priority.color} shape="square">
          {p.priority.name}
        </Badge>
      ) : (
        dash
      );
    case "status":
      return PROBLEM_STATUS_LABEL[p.status].label;
    case "approval":
      return PROBLEM_APPROVAL_LABEL[p.approvalStatus] ?? p.approvalStatus;
    case "knownError":
      return p.knownError ? "Yes" : "No";
    case "created":
      return when(p.createdAt);
    case "updated":
      return when(p.updatedAt);
    case "due":
      return when(p.dueAt);
    case "resolved":
      return when(p.resolvedAt);
    case "closed":
      return when(p.closedAt);
    default: {
      const v = p[key as "technician"];
      return v?.name ?? (key === "technician" ? <span className="text-sd-muted">Unassigned</span> : dash);
    }
  }
}

const PER_COLUMN = 25;

/** Board columns: every status, with the problems in it (completed ones only when they hold any). */
async function problemColumns(where: Prisma.ProblemWhereInput, prefix: string, more: (status: string) => string) {
  const counts = await db.problem.groupBy({ by: ["status"], where, _count: { _all: true } });
  const countOf = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const shown = PROBLEM_STATUSES.filter((s) => !(COMPLETED_STATUSES as readonly string[]).includes(s) || countOf(s) > 0);
  return Promise.all(
    shown.map(async (s) => {
      const rows = await db.problem.findMany({
        where: { AND: [where, { status: s }] },
        orderBy: { createdAt: "desc" },
        take: PER_COLUMN,
        include: { priority: { select: { name: true, color: true } }, technician: { select: { name: true } } },
      });
      return {
        key: s,
        label: PROBLEM_STATUS_LABEL[s].label,
        count: countOf(s),
        moreHref: more(s),
        cards: rows.map((p) => ({
          id: p.id,
          ref: `${prefix}${p.number}`,
          title: p.title,
          href: `/problems/${p.number}`,
          meta: [p.technician?.name ?? "Unassigned", p.knownError ? "Known error" : ""].filter(Boolean).join(" · "),
          color: p.priority?.color,
          colorLabel: p.priority ? `Priority: ${p.priority.name}` : undefined,
        })),
      };
    }),
  );
}
