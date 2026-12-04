import Link from "next/link";
import { notFound } from "next/navigation";
import { ListScreen, ModuleIcon, Paging, RecordCell, TreeScreen, ViewSelector } from "@/components/screens";
import { ToolbarSearch } from "@/components/screens-client";
import { TreePanel, type TreeNode } from "@/components/tree-panel";
import { Table } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { loadPortalProfile } from "@/lib/portal";
import { getSetting } from "@/lib/settings";
import { countByTopic, searchSolutions, solutionRef } from "@/lib/solutions/service";
import { inTopicTree, NO_TOPIC, portalTopicNodes } from "@/lib/solutions/topic-nodes";
import { loadTopicTree, withDescendants } from "@/lib/solutions/topics";
import { formatDateTime } from "@/lib/time";
import { pageNumber } from "@/lib/record-number";

const PAGE_SIZE = 25;

/**
 * The requester's knowledge base: published public articles only, in the console's list layout,
 * with the topics to browse on the left (Phase 339). A topic shows its articles and those of every
 * topic below it; a search keeps to the topic picked.
 */
export default async function PortalSolutions({ searchParams }: PageProps<"/portal/solutions">) {
  const user = await requireUser();
  const kb = await getSetting("solutions");
  if (!kb.portalSearch) notFound();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const page = pageNumber(sp.page);
  const [profile, tree] = await Promise.all([loadPortalProfile(user.id), loadTopicTree()]);
  const visible = { publicOnly: true, viewerGroupIds: profile.userGroupIds } as const;
  const hrefFor = (topic: string) => `/portal/solutions?topic=${encodeURIComponent(topic)}`;
  const asked = typeof sp.topic === "string" ? sp.topic : "";
  const branches = portalTopicNodes(tree, await countByTopic(visible), asked, hrefFor);
  // A topic the requester has nothing to read in (or one that is gone) shows every article.
  const topic = asked && inTopicTree(branches, asked) ? asked : "";
  const scope = topic === NO_TOPIC ? { noTopic: true } : topic ? { topicIds: withDescendants(tree, topic) } : {};
  const { hits, total } = await searchSolutions({ ...visible, ...scope, q, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE });
  const topicName = new Map(tree.map((t) => [t.id, t.name]));
  // Each top branch already counts everything below it.
  const all = branches.reduce((n, b) => n + Number(b.count ?? 0), 0);
  const nodes: TreeNode[] = [{ key: "all", label: "All solutions", href: "/portal/solutions", icon: "all", count: all, current: !topic }, ...branches];
  const title = topic === NO_TOPIC ? "Other articles" : topic ? (topicName.get(topic) ?? "Solutions") : "All solutions";
  const pageHref = (n: number) => {
    const params = new URLSearchParams();
    if (topic) params.set("topic", topic);
    if (q) params.set("q", q);
    if (n > 1) params.set("page", String(n));
    const s = params.toString();
    return s ? `/portal/solutions?${s}` : "/portal/solutions";
  };

  return (
    <TreeScreen tree={<TreePanel label="Solution topics" title="Topics" searchLabel="Search topics" phoneSummary="Browse by topic" currentStyle="bar" nodes={nodes} />}>
      <ListScreen
        embedded
        selector={<ViewSelector title={q ? `Results for “${q}”` : title} label="Solution views" crumbs={[{ label: "Home", href: "/portal" }, { label: "Solutions", href: "/portal/solutions" }]} />}
        filter={<ToolbarSearch label="Search solutions" value={q} keep={{ topic }} />}
        paging={<Paging total={total} page={page} size={PAGE_SIZE} hrefFor={pageHref} />}
        below={
          hits.length === 0 ? (
            <p className="text-[0.8667rem] text-sd-muted">
              Nothing found. You can{" "}
              <Link href="/portal/catalog" className="text-indigo-700 underline">
                raise a request
              </Link>{" "}
              instead.
            </p>
          ) : null
        }
      >
        <Table flush head={["Solution"]} empty="No articles match.">
          {hits.map((h) => (
            <tr key={h.id}>
              <td className="px-4 py-3 md:px-6">
                <RecordCell
                  icon={<ModuleIcon module="solution" decorative />}
                  reference={solutionRef(h.number, kb.prefix)}
                  title={h.title}
                  href={`/portal/solutions/${h.number}`}
                  meta={[
                    { label: "Topic", value: (h.topicId ? topicName.get(h.topicId) : null) ?? "—" },
                    { label: "Updated", value: formatDateTime(h.updatedAt) },
                  ]}
                />
                {h.snippet ? <p className="mt-1 line-clamp-2 text-[0.8667rem] text-sd-label">{h.snippet}</p> : null}
              </td>
            </tr>
          ))}
        </Table>
      </ListScreen>
    </TreeScreen>
  );
}
