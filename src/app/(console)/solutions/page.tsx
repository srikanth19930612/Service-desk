import { solutionCommentCounts } from "@/lib/solutions/comments";
import { getSetting } from "@/lib/settings";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FilterPanel, ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, ViewSelector } from "@/components/screens";
import { AutoSubmitSelect, BulkForm, ToolbarSearch } from "@/components/screens-client";
import { SelectAll } from "@/components/select-all";
import { Badge, Input, Table, cx } from "@/components/ui";
import { ChevronDown } from "lucide-react";
import { bulkSolutionAction } from "./actions";
import { can, requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { searchSolutions, solutionRef, type SearchOptions } from "@/lib/solutions/service";
import { STATUS_BADGE } from "@/lib/solutions/labels";
import { loadTopicTree, withDescendants } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";
import { pageNumber } from "@/lib/record-number";

const VIEWS = {
  published: "Published",
  mine: "My drafts",
  pending: "Pending approval",
  rejected: "Sent back",
  review: "Due for review",
  expired: "Expired",
  all: "All",
  trash: "Trash",
} as const;
type View = keyof typeof VIEWS;
const FORM = "solution-bulk";

const PAGE_SIZE = 25;

export default async function SolutionsPage({ searchParams }: PageProps<"/solutions">) {
  const user = await requireUser();
  const solPrefix = (await getSetting("solutions")).prefix;
  if (!can(user, "solutions", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "published") as View;
  const q = typeof sp.q === "string" ? sp.q : "";
  const topic = typeof sp.topic === "string" ? sp.topic : "";
  const page = pageNumber(sp.page);
  const canCreate = can(user, "solutions", "create");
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
  const { hits, total } = await searchSolutions({
    ...byView[view],
    viewer: { id: user.id, groupIds: user.groupIds, canApprove: can(user, "solutions", "approve") },
    q,
    topicIds: topic ? withDescendants(tree, topic) : undefined,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const topicName = new Map(tree.map((t) => [t.id, t.path]));
  // Phase 144: who each solution is shared with, and the actions on the selected ones.
  const canApprove = can(user, "solutions", "approve");
  const canDelete = can(user, "solutions", "delete");
  const canEditAny = can(user, "solutions", "edit") || canCreate;
  const bulk = canEditAny || canApprove || canDelete;
  const [commentCounts, sharing, groups] = await Promise.all([
    solutionCommentCounts(hits.map((h) => h.id)),
    db.solution.findMany({ where: { id: { in: hits.map((h) => h.id) } }, select: { id: true, sharedGroupIds: true } }),
    db.technicianGroup.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const groupName = new Map(groups.map((g) => [g.id, g.name]));
  const sharedTo = new Map(sharing.map((s) => [s.id, s.sharedGroupIds.length ? s.sharedGroupIds.map((g) => groupName.get(g) ?? "—").join(", ") : "All technicians"]));
  const popover = "absolute left-0 top-full z-30 mt-1 w-72 space-y-2 rounded-md border border-sd-border bg-white p-3 shadow-lg";
  const qs = (patch: Record<string, string | number>) => {
    const p = new URLSearchParams({ view, ...(q ? { q } : {}), ...(topic ? { topic } : {}) });
    for (const [k, v] of Object.entries(patch)) p.set(k, String(v));
    return `?${p}`;
  };

  return (
    <ListScreen
      selector={
        <ViewSelector
          title={VIEWS[view]}
          label="Solution views"
          current={view}
          views={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: `/solutions${qs({ view: v, page: 1 })}` }))}
        />
      }
      filter={
        <>
          <FilterPanel active={Boolean(topic)}>
            <form className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="view" value={view} />
              {q ? <input type="hidden" name="q" value={q} /> : null}
              <AutoSubmitSelect name="topic" defaultValue={topic} aria-label="Topic" className="h-[2rem] max-w-full rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text">
                <option value="">All topics</option>
                {tree.map((t) => (
                  <option key={t.id} value={t.id}>
                    {"  ".repeat(t.depth)}
                    {t.name}
                  </option>
                ))}
              </AutoSubmitSelect>
              <noscript>
                <button className={listToolButton}>Apply</button>
              </noscript>
            </form>
          </FilterPanel>
          <ToolbarSearch label="Search solutions" value={q} keep={{ view, topic }} />
        </>
      }
      right={
        can(user, "solutions", "edit") ? (
          <Link href="/solutions/topics" className={listToolButton}>
            Topics
          </Link>
        ) : null
      }
      toolbar={
        <>
          {canCreate ? <NewSplitButton href="/solutions/new" label="New solution" templates={templates} templateHref={(id) => `/solutions/new?template=${encodeURIComponent(id)}`} /> : null}
          {bulk && view !== "trash" && canEditAny ? (
            <details name="solution-tools" className="relative">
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
            <details name="solution-tools" className="relative">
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
            <details name="solution-tools" className="relative">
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
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/solutions${qs({ page: n })}`} />}
    >
      {bulk ? <BulkForm id={FORM} action={bulkSolutionAction} confirm={{ trash: "Move the selected solutions to the trash?" }} /> : null}
      <Table flush head={bulk ? [<SelectAll key="all" name="ids" form={FORM} label="Select all solutions" />, "Solution"] : ["Solution"]} empty="No solutions found.">
        {hits.map((h) => {
          const status = STATUS_BADGE[h.status];
          const ref = solutionRef(h.number, solPrefix);
          return (
            <tr key={h.id}>
              {bulk ? (
                <td className="w-[1%] py-3 pl-4 align-top md:pl-6">
                  <input type="checkbox" form={FORM} name="ids" value={h.id} aria-label={`Select ${ref}`} className="h-4 w-4 accent-indigo-600" />
                </td>
              ) : null}
              <td className="px-4 py-3 md:px-6">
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
                    { label: "Shared to", value: sharedTo.get(h.id) ?? "All technicians" },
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
    </ListScreen>
  );
}
