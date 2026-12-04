// Phase 339: the portal knowledge base's topic tree. Pure, so it is unit-tested without the database.
import type { TreeNode } from "@/components/tree-panel";
import type { TopicNode } from "./topics";

/** The key of the branch for articles filed under no topic. */
export const NO_TOPIC = "none";

/**
 * The topics a requester can browse, nested, each counting the articles they can read in it and
 * every topic below it. Topics with nothing to read are left out (as the catalog leaves out empty
 * categories); "Other articles" holds those without a topic. `current` is a topic id, NO_TOPIC or "".
 */
export function portalTopicNodes(tree: TopicNode[], counts: Map<string | null, number>, current: string, hrefFor: (topic: string) => string): TreeNode[] {
  const kids = new Map<string | null, TopicNode[]>();
  for (const t of tree) kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t]);
  const build = (parentId: string | null): { nodes: TreeNode[]; total: number } => {
    let total = 0;
    const nodes: TreeNode[] = [];
    for (const t of kids.get(parentId) ?? []) {
      const below = build(t.id);
      const n = (counts.get(t.id) ?? 0) + below.total;
      total += n;
      if (!n) continue;
      // A branch opens when the topic picked is inside it.
      const holdsCurrent = below.nodes.some(function has(c): boolean {
        return Boolean(c.current || c.children?.some(has));
      });
      nodes.push({ key: t.id, label: t.name, href: hrefFor(t.id), icon: "folder", count: n, current: t.id === current, ...(below.nodes.length ? { children: below.nodes, open: holdsCurrent } : {}) });
    }
    return { nodes, total };
  };
  const { nodes } = build(null);
  const loose = counts.get(null) ?? 0;
  return loose ? [...nodes, { key: NO_TOPIC, label: "Other articles", href: hrefFor(NO_TOPIC), icon: "folder", count: loose, current: current === NO_TOPIC }] : nodes;
}

/** True when `id` names a node of the tree (or the no-topic branch). Pure. */
export function inTopicTree(nodes: TreeNode[], id: string): boolean {
  return nodes.some((n) => n.key === id || (n.children ? inTopicTree(n.children, id) : false));
}
