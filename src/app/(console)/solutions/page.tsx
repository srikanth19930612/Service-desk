import { solutionCommentCounts } from "@/lib/solutions/comments";
import { getSetting } from "@/lib/settings";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FilterPanel, ListScreen, listToolButton, ModuleIcon, NewSplitButton, Paging, RecordCell, ViewSelector } from "@/components/screens";
import { AutoSubmitSelect, ToolbarSearch } from "@/components/screens-client";
import { Badge, Table } from "@/components/ui";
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
  const commentCounts = await solutionCommentCounts(hits.map((h) => h.id));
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
              <AutoSubmitSelect name="topic" defaultValue={topic} aria-label="Topic" className="h-[2rem] rounded border border-sd-input bg-white px-2 text-[0.8667rem] text-sd-text">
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
      toolbar={canCreate ? <NewSplitButton href="/solutions/new" label="New solution" templates={templates} templateHref={(id) => `/solutions/new?template=${encodeURIComponent(id)}`} /> : null}
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/solutions${qs({ page: n })}`} />}
    >
      <Table flush head={["Solution"]} empty="No solutions found.">
        {hits.map((h) => {
          const status = STATUS_BADGE[h.status];
          return (
            <tr key={h.id}>
              <td className="px-4 py-3 md:px-6">
                <RecordCell
                  icon={<ModuleIcon module="solution" decorative />}
                  reference={solutionRef(h.number, solPrefix)}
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
