import Link from "next/link";
import { redirect } from "next/navigation";
import { FilterPanel, ListScreen, Paging, ViewSelector, toolButton } from "@/components/screens";
import { Badge, ButtonLink } from "@/components/ui";
import { can, requireUser } from "@/lib/auth/session";
import { searchSolutions, solutionRef, type SearchOptions } from "@/lib/solutions/service";
import { STATUS_BADGE } from "@/lib/solutions/labels";
import { loadTopicTree, withDescendants } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";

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
  if (!can(user, "solutions", "view")) redirect("/forbidden");
  const sp = await searchParams;
  const view = (typeof sp.view === "string" && sp.view in VIEWS ? sp.view : "published") as View;
  const q = typeof sp.q === "string" ? sp.q : "";
  const topic = typeof sp.topic === "string" ? sp.topic : "";
  const page = Math.max(1, Number(sp.page) || 1);
  const tree = await loadTopicTree();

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
          count={`${total} solution${total === 1 ? "" : "s"}`}
          label="Solution views"
          current={view}
          views={(Object.keys(VIEWS) as View[]).map((v) => ({ key: v, label: VIEWS[v], href: `/solutions?view=${v}${q ? `&q=${encodeURIComponent(q)}` : ""}` }))}
        />
      }
      right={
        <>
          {can(user, "solutions", "edit") ? (
            <ButtonLink href="/solutions/topics" variant="secondary">
              Topics
            </ButtonLink>
          ) : null}
          {can(user, "solutions", "create") ? <ButtonLink href="/solutions/new">New solution</ButtonLink> : null}
        </>
      }
      toolbar={
        <FilterPanel active={Boolean(q || topic)}>
          <form className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="view" value={view} />
            <input name="q" defaultValue={q} placeholder="Search solutions" aria-label="Search solutions" className="h-[30px] w-80 rounded border border-sd-input px-3 text-[13px]" />
            <select name="topic" defaultValue={topic} aria-label="Topic" className="h-[30px] rounded border border-sd-input bg-white px-2 text-[13px]">
              <option value="">All topics</option>
              {tree.map((t) => (
                <option key={t.id} value={t.id}>
                  {"  ".repeat(t.depth)}
                  {t.name}
                </option>
              ))}
            </select>
            <button className={toolButton}>Search</button>
          </form>
        </FilterPanel>
      }
      paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={(n) => `/solutions${qs({ page: n })}`} />}
    >
      {hits.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-sd-muted">No solutions found.</p>
      ) : (
        <ul className="divide-y divide-sd-border">
          {hits.map((h) => (
            <li key={h.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500">{solutionRef(h.number)}</span>
                <Link href={`/solutions/${h.number}`} className="font-medium text-indigo-700 hover:underline">
                  {h.title}
                </Link>
                <Badge color={STATUS_BADGE[h.status]?.color}>{STATUS_BADGE[h.status]?.label ?? h.status}</Badge>
                {h.isPublic ? <Badge>Public</Badge> : <Badge>Internal</Badge>}
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-slate-600">{h.snippet}</p>
              <p className="mt-1 text-xs text-slate-400">
                {h.topicId ? `${topicName.get(h.topicId) ?? ""} · ` : ""}
                {h.views} views · {h.helpfulCount} found it helpful · updated {formatDateTime(h.updatedAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </ListScreen>
  );
}
