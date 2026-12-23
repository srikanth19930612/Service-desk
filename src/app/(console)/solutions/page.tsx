import { solutionCommentCounts } from "@/lib/solutions/comments";
import { getSetting } from "@/lib/settings";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { ActionForm, ConfirmButton, FieldError } from "@/components/action-form";
import { ListColumnsMenu } from "@/components/list-columns-menu";
import { FilterPanel, ListScreen, ModuleIcon, NewSplitButton, Paging, RecordCell, SortHead, TreeScreen, ViewSelector } from "@/components/screens";
import { AutoSubmitSelect, BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { TableSettings } from "@/components/table-settings";
import { TreePanel } from "@/components/tree-panel";
import { Badge, Input, Table, Td, cx, listToolButton, menuItem } from "@/components/ui";
import { ChevronDown, ExternalLink, LayoutList, List, Plus, Settings, Trash2 } from "lucide-react";
import { addTopic, bulkSolutionAction, solutionRowAction } from "./actions";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { listColumnsFor } from "@/lib/list-columns-store";
import { listDensityFor, listRefreshFor } from "@/lib/list-refresh-store";
import { pageSizeOf, sortDirOf, sortKeyOf } from "@/lib/list-table";
import { NO_TOPIC_LABEL, SOLUTION_PAGE_SIZE, SOLUTION_VIEWS as VIEWS, solutionListHref, solutionRowMenu, solutionViewOf, topicHeading, type SolutionListState, type SolutionRowMenu, type SolutionView as View } from "@/lib/solutions/console-list";
import { SOLUTION_SORTS, type SolutionSortKey } from "@/lib/solutions/list-sort";
import { canEditSolution, countByTopic, searchSolutions, solutionListDetails, solutionRef, type SearchOptions, type SolutionHit, type SolutionListDetail } from "@/lib/solutions/service";
import { STATUS_BADGE } from "@/lib/solutions/labels";
import { NO_TOPIC, topicNodes } from "@/lib/solutions/topic-nodes";
import { loadTopicTree, withDescendants, type TopicNode } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";
import { pageNumber } from "@/lib/record-number";

const FORM = "solution-bulk";

const layoutLink = (on: boolean) => cx("flex w-[2rem] items-center justify-center", on ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-50");
const rowTool = "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-indigo-700";
const panelLink = "inline-flex h-7 items-center gap-1 rounded-md px-1.5 text-[0.75rem] font-medium text-sd-text hover:bg-indigo-50 hover:text-indigo-700";
const panelField = "mt-1 block h-[2.375rem] w-full rounded-[0.625rem] border border-sd-input bg-white px-2 text-[0.8125rem] text-sd-text focus:border-indigo-500 focus:outline-none";

/** Phase 408: the table layout's columns that sort the list, by the sort they stand for. */
const COLUMN_SORT: Partial<Record<string, SolutionSortKey>> = { topic: "topic", status: "status", author: "author", views: "views", helpful: "helpful", reviewAt: "reviewAt", created: "createdAt", updated: "updatedAt" };

export default async function SolutionsPage({ searchParams }: PageProps<"/solutions">) {
  const user = await requireUser();
  const solPrefix = (await getSetting("solutions")).prefix;
  if (!can(user, "solutions", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const view = solutionViewOf(sp.view);
  const q = typeof sp.q === "string" ? sp.q : "";
  const topic = typeof sp.topic === "string" ? sp.topic : "";
  const page = pageNumber(sp.page);
  // Phase 408: the rows are the list as it always was; `layout=table` asks for the table. Table
  // settings (rows per page, the column that sorts) serve both, and stay in the address.
  const table = sp.layout === "table";
  const size = pageSizeOf(sp.size, SOLUTION_PAGE_SIZE);
  const sort = sortKeyOf(SOLUTION_SORTS, sp.sort);
  const dir = sortDirOf(sp.dir) ?? "desc";
  const state: SolutionListState = { view, q, topic, table, size, sort, dir };
  const canCreate = can(user, "solutions", "create");
  const canManageTopics = can(user, "solutions", "edit");
  const [tree, templates] = await Promise.all([
    loadTopicTree(),
    canCreate ? db.solutionTemplate.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);

  const byView: Record<View, SearchOptions> = {
    published: { status: "APPROVED" },
    mine: { status: "DRAFT", authorId: user.id },
    pending: { awaitingReview: true },
    rejected: { status: "REJECTED" },
    review: { due: "review" },
    expired: { due: "expired" },
    all: {},
    trash: { deleted: true },
  };
  const canApprove = can(user, "solutions", "approve");
  const viewer = { id: user.id, groupIds: user.groupIds, canApprove };
  // What the list shows before a topic is picked: the tree counts exactly this, so a count never
  // tells of a solution the list itself would leave out (another view's, or one not shared).
  const shown: SearchOptions = { ...byView[view], viewer, q };
  const inTopic: SearchOptions = topic === NO_TOPIC ? { noTopic: true } : topic ? { topicIds: withDescendants(tree, topic) } : {};
  const [{ hits, total }, counts] = await Promise.all([
    searchSolutions({ ...shown, ...inTopic, sort: sort ? { key: sort, dir } : undefined, limit: size, offset: (page - 1) * size }),
    countByTopic(shown),
  ]);
  const topicName = new Map(tree.map((t) => [t.id, t.path]));
  // Phase 144: who each solution is shared with, and the actions on the selected ones.
  const canDelete = can(user, "solutions", "delete");
  const canEditAny = canManageTopics || canCreate;
  const bulk = canEditAny || canApprove || canDelete;
  const ids = hits.map((h) => h.id);
  const [commentCounts, details, groups, columns, refreshEvery, density] = await Promise.all([
    solutionCommentCounts(ids),
    // Phase 408: the author, sharing and review date of the page's solutions, read again within this person's sharing.
    solutionListDetails(ids, viewer),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    table ? listColumnsFor(user.id, "solutions") : [],
    listRefreshFor(user.id, "solutions"),
    listDensityFor(user.id, "solutions"),
  ]);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const sharedTo = (id: string) => {
    const with_ = details.get(id)?.sharedGroupIds ?? [];
    return with_.length ? with_.map((g) => groupName.get(g) ?? "—").join(", ") : "All technicians";
  };
  const popover = "absolute left-0 top-full z-30 mt-1 w-72 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg";
  const href = (patch: Record<string, string | number | null> = {}) => solutionListHref(state, patch);
  const topicHref = (t: string) => href({ topic: t || null });
  const heading = topicHeading(tree, topic, VIEWS[view], topicHref);
  const everything = [...counts.values()].reduce((sum, n) => sum + n, 0);
  // A row's menu, as the solution's own page offers each entry.
  const menuOf = (h: SolutionHit): SolutionRowMenu => {
    const isDeleted = view === "trash";
    const d = details.get(h.id);
    return solutionRowMenu({ technician: user.userType === "TECHNICIAN", canDelete }, { editable: Boolean(d) && canEditSolution(user.id, canManageTopics, { authorId: d?.authorId ?? null, status: h.status, isDeleted }), isDeleted });
  };
  const rowTools = (h: SolutionHit, ref: string) => <RowTools id={h.id} number={h.number} reference={ref} bulk={bulk} menu={menuOf(h)} />;
  const selectAll = bulk ? <SelectAll key="all" name="ids" form={FORM} label="Select all solutions" /> : null;
  const actionsHead = (
    <span key="actions" className="sr-only">
      Actions
    </span>
  );
  // The table's heads: the ones that sort are links, and the one sorting now says which way.
  const sortHead = (key: SolutionSortKey, label: string) => (
    <SortHead key={key} label={label} href={href({ sort: key, dir: sort === key && dir === "asc" ? "desc" : "asc" })} arrow={sort !== key ? null : dir === "desc" ? "down" : "up"} />
  );
  const tableSorts: (SolutionSortKey | undefined)[] = [undefined, "number", "title", ...columns.map((c) => COLUMN_SORT[c.key])];
  const sorted = Object.fromEntries(tableSorts.flatMap((key, i) => (key && key === sort ? [[i, dir === "asc" ? "ascending" : "descending"] as const] : [])));

  return (
    <TreeScreen
      tree={
        <>
          <TopicPanelHead canManage={canManageTopics} ownerId={user.userType === "TECHNICIAN" ? user.id : ""} tree={tree} inside={topicName.has(topic) ? topic : ""} trashHref={href({ view: "trash", topic: null })} inTrash={view === "trash"} />
          <TreePanel
            label="Solution topics"
            searchLabel="Search topics"
            phoneSummary="Browse by topic"
            currentStyle="bold"
            expandAll
            nodes={[
              { key: "all", label: "All topics", href: topicHref(""), icon: "all", count: everything, current: !topic },
              ...topicNodes(tree, counts, topic, topicHref, { keepEmpty: true, looseLabel: NO_TOPIC_LABEL, openCurrent: true }),
            ]}
          />
        </>
      }
    >
      <ListScreen
        embedded
        selector={
          <ViewSelector
            title={heading.title}
            label="Solution views"
            current={view}
            crumbs={heading.crumbs}
            views={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: href({ view: v, page: 1 }) }))}
          />
        }
        filter={
          <>
            <FilterPanel active={Boolean(topic)}>
              <form className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="view" value={view} />
                {q ? <input type="hidden" name="q" value={q} /> : null}
                {table ? <input type="hidden" name="layout" value="table" /> : null}
                {size !== SOLUTION_PAGE_SIZE ? <input type="hidden" name="size" value={size} /> : null}
                {sort ? <input type="hidden" name="sort" value={sort} /> : null}
                {sort ? <input type="hidden" name="dir" value={dir} /> : null}
                <AutoSubmitSelect name="topic" defaultValue={topic} aria-label="Topic" className="h-[2rem] max-w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text">
                  <option value="">All topics</option>
                  {tree.map((t) => (
                    <option key={t.id} value={t.id}>
                      {"  ".repeat(t.depth)}
                      {t.name}
                    </option>
                  ))}
                  <option value={NO_TOPIC}>{NO_TOPIC_LABEL}</option>
                </AutoSubmitSelect>
                <noscript>
                  <button className={listToolButton}>Apply</button>
                </noscript>
              </form>
            </FilterPanel>
            <ToolbarSearch label="Search solutions" value={q} keep={{ view, topic, layout: table ? "table" : "", size: size !== SOLUTION_PAGE_SIZE ? String(size) : "", sort: sort ?? "", dir: sort ? dir : "" }} />
          </>
        }
        right={
          <nav aria-label="Layout" className="inline-flex h-[1.7333rem] divide-x divide-sd-input overflow-hidden rounded border border-sd-input bg-white">
            <Link href={href({ layout: "table" })} aria-current={table ? "page" : undefined} title="List view" className={layoutLink(table)}>
              <List className="h-4 w-4" aria-hidden />
              <span className="sr-only">List view</span>
            </Link>
            <Link href={href({ layout: null })} aria-current={!table ? "page" : undefined} title="Detail view" className={layoutLink(!table)}>
              <LayoutList className="h-4 w-4" aria-hidden />
              <span className="sr-only">Detail view</span>
            </Link>
          </nav>
        }
        toolbar={
          <>
            {canCreate ? <NewSplitButton href="/solutions/new" label="New solution" templates={templates} templateHref={(id) => `/solutions/new?template=${encodeURIComponent(id)}`} /> : null}
            {bulk && view !== "trash" && canEditAny ? (
              <details name="solution-tools" data-menu="bulk-share" className="relative">
                <summary className={cx(listToolButton, "cursor-pointer list-none")}>
                  Share
                  <ChevronDown className="h-3 w-3" aria-hidden />
                </summary>
                <fieldset className={popover}>
                  <legend className="sr-only">Share with technician groups</legend>
                  <p className="text-xs text-sd-label">Technician groups; none ticked shares with all technicians.</p>
                  <div className="max-h-48 space-y-1 overflow-y-auto">
                    {groups.map((g) => (
                      <label key={g.id} className="flex items-center gap-2 text-[0.8667rem]">
                        <input type="checkbox" form={FORM} name="groupIds" value={g.id} className="h-4 w-4 accent-indigo-600" />
                        {g.name}
                      </label>
                    ))}
                  </div>
                  <button type="submit" form={FORM} name="op" value="share" className={listToolButton}>
                    Share
                  </button>
                </fieldset>
              </details>
            ) : null}
            {bulk && view !== "trash" && canApprove ? (
              <details name="solution-tools" data-menu="bulk-approve" className="relative">
                <summary className={cx(listToolButton, "cursor-pointer list-none")}>
                  Approve actions
                  <ChevronDown className="h-3 w-3" aria-hidden />
                </summary>
                <div className={popover}>
                  <button type="submit" form={FORM} name="op" value="approve" className={listToolButton}>
                    Approve
                  </button>
                  <label className="block text-[0.8667rem]">
                    <span className="mb-1 block text-xs text-sd-label">Reason for rejecting</span>
                    <Input form={FORM} name="comment" aria-label="Reason for rejecting" />
                  </label>
                  <button type="submit" form={FORM} name="op" value="reject" className={listToolButton}>
                    Reject
                  </button>
                </div>
              </details>
            ) : null}
            {bulk && view !== "trash" && canEditAny ? (
              <details name="solution-tools" data-menu="bulk-move" className="relative">
                <summary className={cx(listToolButton, "cursor-pointer list-none")}>
                  Move
                  <ChevronDown className="h-3 w-3" aria-hidden />
                </summary>
                <div className={popover}>
                  <label className="block text-[0.8667rem]">
                    <span className="mb-1 block text-xs text-sd-label">Move to</span>
                    <select form={FORM} name="topicId" aria-label="Move to topic" className="h-[2rem] w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text">
                      <option value="">No topic</option>
                      {tree.map((t) => (
                        <option key={t.id} value={t.id}>
                          {"  ".repeat(t.depth)}
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" form={FORM} name="op" value="move" className={listToolButton}>
                    Move
                  </button>
                </div>
              </details>
            ) : null}
            {bulk && canDelete ? (
              view === "trash" ? (
                <button type="submit" form={FORM} name="op" value="restore" className={listToolButton}>
                  Restore
                </button>
              ) : (
                <button type="submit" form={FORM} name="op" value="trash" className={listToolButton}>
                  Delete
                </button>
              )
            ) : null}
          </>
        }
        paging={<Paging total={total} page={page} size={size} hrefFor={(n) => href({ page: n })} />}
        tools={
          <>
            {table ? <ListColumnsMenu list="solutions" shown={columns} align="right" /> : null}
            <TableSettings
              action="/solutions"
              sorts={SOLUTION_SORTS}
              sort={sort}
              dir={dir}
              size={size}
              keep={{ view, q, topic, layout: table ? "table" : "" }}
              defaultOrder="The view's order (latest change first; best match in a search)"
              refresh={{ list: "solutions", minutes: refreshEvery }}
              density={density}
            />
          </>
        }
      >
        {bulk ? <BulkForm id={FORM} action={bulkSolutionAction} confirm={{ trash: "Move the selected solutions to the trash?" }} /> : null}
        {table ? (
          <Table
            flush
            compact={density === "compact"}
            sorted={sorted}
            head={[selectAll ?? actionsHead, sortHead("number", "Solution ID"), sortHead("title", "Title"), ...columns.map((c) => (COLUMN_SORT[c.key] ? sortHead(COLUMN_SORT[c.key]!, c.label) : c.label))]}
            empty="No solutions found."
          >
            {hits.map((h) => {
              const ref = solutionRef(h.number, solPrefix);
              return (
                <tr key={h.id}>
                  <Td className="w-[1%] whitespace-nowrap">{rowTools(h, ref)}</Td>
                  <Td className="whitespace-nowrap font-mono text-[0.8125rem] text-sd-ref">
                    <Link href={`/solutions/${h.number}`} className="hover:text-indigo-700">
                      {ref}
                    </Link>
                  </Td>
                  <Td className="min-w-[14rem]">
                    <Link href={`/solutions/${h.number}`} className="font-semibold text-sd-title hover:text-indigo-700">
                      {h.title}
                    </Link>
                  </Td>
                  {columns.map((col) => (
                    <Td key={col.key} className="whitespace-nowrap">
                      {solutionCell(col.key, h, { topic: h.topicId ? topicName.get(h.topicId) : undefined, sharedTo: sharedTo(h.id), comments: commentCounts.get(h.id) ?? 0, detail: details.get(h.id) })}
                    </Td>
                  ))}
                </tr>
              );
            })}
          </Table>
        ) : (
          <Table flush compact={density === "compact"} head={[selectAll ?? actionsHead, "Solution"]} empty="No solutions found.">
            {hits.map((h) => {
              const status = STATUS_BADGE[h.status];
              const ref = solutionRef(h.number, solPrefix);
              return (
                <tr key={h.id}>
                  <td className="w-[1%] py-3 pl-4 align-top md:pl-6">{rowTools(h, ref)}</td>
                  {/* The facts wrap: on one line they made the table wider than its panel, text and all. */}
                  <td className="px-4 py-3 md:px-6 [&_.truncate]:whitespace-normal">
                    <RecordCell
                      icon={<ModuleIcon module="solution" decorative />}
                      reference={ref}
                      title={h.title}
                      href={`/solutions/${h.number}`}
                      extra={h.isPublic ? <Badge>Public</Badge> : null}
                      meta={[
                        { label: "Topic", value: (h.topicId ? topicName.get(h.topicId) : null) ?? "—" },
                        {
                          label: "Status",
                          value: status ? (
                            <Badge color={status.color} shape="square">
                              {status.label}
                            </Badge>
                          ) : (
                            h.status
                          ),
                        },
                        { label: "Shared to", value: sharedTo(h.id) },
                        { label: "Visibility", value: h.isPublic ? "Public" : "Internal" },
                        { label: "Views", value: h.views },
                        { label: "Helpful", value: h.helpfulCount },
                        { label: "Comments", value: commentCounts.get(h.id) ?? 0 },
                        { label: "Updated", value: formatDateTime(h.updatedAt) },
                      ]}
                    />
                    {h.snippet ? <p className="mt-1 line-clamp-2 text-[0.8667rem] text-sd-label">{h.snippet}</p> : null}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </ListScreen>
    </TreeScreen>
  );
}

/**
 * Phase 408: the head of the topic panel. Everyone gets the way to the trash (the Trash view, as
 * the views menu has it); those who may manage topics (solutions.edit) also get New topic, a small
 * form in the panel's own flow, and the way to the page that renames, reorders and deletes topics.
 */
function TopicPanelHead({ canManage, ownerId, tree, inside, trashHref, inTrash }: { canManage: boolean; ownerId: string; tree: TopicNode[]; inside: string; trashHref: string; inTrash: boolean }) {
  return (
    <div role="group" aria-label="Topic tools" className="border-b border-sd-border px-3 pb-2">
      <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5">
        <p className="mr-auto px-1 text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-sd-muted">Topics</p>
        {canManage ? (
          <Link href="/solutions/topics" className={panelLink}>
            Manage topics
          </Link>
        ) : null}
        <Link href={trashHref} aria-current={inTrash ? "page" : undefined} className={cx(panelLink, inTrash && "bg-indigo-50 text-indigo-700")}>
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
          Trash
        </Link>
      </div>
      {canManage ? (
        <details data-menu="new-topic" className="mt-1">
          <summary className={cx(listToolButton, "w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            New topic
          </summary>
          {/* In the panel's flow: the panel scrolls, which would clip a floating form. */}
          <ActionForm action={addTopic} submitLabel="Add topic" className="mt-2 space-y-2">
            {/* The topic's owner is the person who adds it, as the topics page chooses by default; it is changed there. */}
            {ownerId ? <input type="hidden" name="ownerId" value={ownerId} /> : null}
            <div>
              <label htmlFor="new-topic-name" className="block text-[0.75rem] font-semibold text-sd-text">
                Topic name
              </label>
              <Input id="new-topic-name" name="name" required maxLength={120} autoComplete="off" className="mt-1" />
              <FieldError name="name" />
            </div>
            <div>
              <label htmlFor="new-topic-inside" className="block text-[0.75rem] font-semibold text-sd-text">
                Inside
              </label>
              {/* The topic picked in the tree is where a new one most likely goes. The key draws it anew when another is picked. */}
              <select key={inside} id="new-topic-inside" name="parentId" defaultValue={inside} className={panelField}>
                <option value="">Top level</option>
                {tree.map((t) => (
                  <option key={t.id} value={t.id}>
                    {"  ".repeat(t.depth)}
                    {t.name}
                  </option>
                ))}
              </select>
              <FieldError name="parentId" />
            </div>
          </ActionForm>
        </details>
      ) : null}
    </div>
  );
}

/**
 * Phase 408: what stands before a row in both layouts: its tick box, the gear with the row's menu,
 * and a link that opens the solution in a new tab. The menu's "Move to trash" and "Restore from
 * trash" are forms of their own that carry this row's id alone; the toolbar's buttons send the
 * ticked rows.
 */
function RowTools({ id, number, reference, bulk, menu }: { id: string; number: number; reference: string; bulk: boolean; menu: SolutionRowMenu }) {
  return (
    <div className="flex items-start gap-1">
      {bulk ? <input type="checkbox" form={FORM} name="ids" value={id} aria-label={`Select ${reference}`} className="mt-1 h-4 w-4 shrink-0 accent-indigo-600" /> : null}
      <details data-menu="row-actions" className="relative">
        <summary aria-label={`Actions for ${reference}`} title="Actions" className={cx(rowTool, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>
          <Settings className="h-4 w-4" aria-hidden />
        </summary>
        {/* In the row's flow: the table scrolls sideways, which would clip a floating menu. */}
        <div className="mt-1 w-40 rounded border border-sd-border bg-white py-1 shadow-sm">
          {menu.edit ? (
            <Link href={`/solutions/${number}/edit`} className={menuItem}>
              Edit
            </Link>
          ) : null}
          {menu.forward ? (
            <Link href={`/solutions/${number}?compose=forward#forward`} className={menuItem}>
              Forward
            </Link>
          ) : null}
          {menu.print ? (
            <Link href={`/print/solutions/${number}`} target="_blank" prefetch={false} className={menuItem}>
              Print
            </Link>
          ) : null}
          {menu.trash ? <ConfirmButton action={solutionRowAction.bind(null, id, "trash")} label="Move to trash" variant="menu" confirm={`Move ${reference} to the trash?`} /> : null}
          {menu.restore ? <ConfirmButton action={solutionRowAction.bind(null, id, "restore")} label="Restore from trash" variant="menu" /> : null}
        </div>
      </details>
      {/* Named by the reference, not the title: the title's own link is the one a search by title should find. */}
      <Link href={`/solutions/${number}`} target="_blank" rel="noopener" prefetch={false} aria-label={`Open ${reference} in a new tab`} title="Open in a new tab" className={rowTool}>
        <ExternalLink className="h-4 w-4" aria-hidden />
      </Link>
    </div>
  );
}

const dash = <span className="text-slate-400">—</span>;

/** One cell of the table layout. */
function solutionCell(key: string, h: SolutionHit, more: { topic: string | undefined; sharedTo: string; comments: number; detail: SolutionListDetail | undefined }): ReactNode {
  switch (key) {
    case "topic":
      return more.topic ?? dash;
    case "sharedTo":
      return more.sharedTo;
    case "visibility":
      return h.isPublic ? "Public" : "Internal";
    case "status": {
      const status = STATUS_BADGE[h.status];
      return status ? (
        <Badge color={status.color} shape="square">
          {status.label}
        </Badge>
      ) : (
        h.status
      );
    }
    case "helpful":
      return h.helpfulCount;
    case "comments":
      return more.comments;
    case "author":
      return more.detail?.author?.name ?? dash;
    case "views":
      return h.views;
    case "reviewAt":
      return more.detail?.reviewAt ? formatDateTime(more.detail.reviewAt) : dash;
    case "created":
      return more.detail ? formatDateTime(more.detail.createdAt) : dash;
    case "updated":
      return formatDateTime(h.updatedAt);
    default:
      return dash;
  }
}
