// Phase 339: the portal knowledge base's topic tree. Pure, so it is unit-tested without the database.
// Phase 408: the console's solution list draws the same tree, with its own options.
import type { TreeNode } from "@/components/tree-panel";
import type { TopicNode } from "./topics";

/** The key of the branch for articles filed under no topic. */
export const NO_TOPIC = "none";

export type TopicNodeOptions = {
  /**
   * Keep topics with nothing in them, and the no-topic branch at 0 (the console: a topic just added
   * has to show, and a view with nothing in a topic still lists it). The portal leaves them out.
   */
  keepEmpty?: boolean;
  /** The name of the branch for articles under no topic ("Other articles" unless given). */
  looseLabel?: string;
  /** Also unfold the branch that is picked itself, so its sub-topics show (the console). */
  openCurrent?: boolean;
};

/**
 * The topics nested, each counting the articles of `counts` in it and in every topic below it, and
 * a last branch for the articles under no topic. `current` is a topic id, NO_TOPIC or "".
 */
export function topicNodes(tree: TopicNode[], counts: Map<string | null, number>, current: string, hrefFor: (topic: string) => string, options: TopicNodeOptions = {}): TreeNode[] {
  const kids = new Map<string | null, TopicNode[]>();
  for (const t of tree) kids.set(t.parentId, [...(kids.get(t.parentId) ?? []), t]);
  const build = (parentId: string | null): { nodes: TreeNode[]; total: number } => {
    let total = 0;
    const nodes: TreeNode[] = [];
    for (const t of kids.get(parentId) ?? []) {
      const below = build(t.id);
      const n = (counts.get(t.id) ?? 0) + below.total;
      total += n;
      if (!n && !options.keepEmpty) continue;
      // A branch opens when the topic picked is inside it.
      const holdsCurrent = below.nodes.some(function has(c): boolean {
        return Boolean(c.current || c.children?.some(has));
      });
      const open = holdsCurrent || Boolean(options.openCurrent && t.id === current);
      nodes.push({ key: t.id, label: t.name, href: hrefFor(t.id), icon: "folder", count: n, current: t.id === current, ...(below.nodes.length ? { children: below.nodes, open } : {}) });
    }
    return { nodes, total };
  };
  const { nodes } = build(null);
  const loose = counts.get(null) ?? 0;
  return loose || options.keepEmpty ? [...nodes, { key: NO_TOPIC, label: options.looseLabel ?? "Other articles", href: hrefFor(NO_TOPIC), icon: "folder", count: loose, current: current === NO_TOPIC }] : nodes;
}

/**
 * The topics a requester can browse, nested, each counting the articles they can read in it and
 * every topic below it. Topics with nothing to read are left out (as the catalog leaves out empty
 * categories); "Other articles" holds those without a topic. `current` is a topic id, NO_TOPIC or "".
 */
export function portalTopicNodes(tree: TopicNode[], counts: Map<string | null, number>, current: string, hrefFor: (topic: string) => string): TreeNode[] {
  return topicNodes(tree, counts, current, hrefFor);
}

/** True when `id` names a node of the tree (or the no-topic branch). Pure. */
export function inTopicTree(nodes: TreeNode[], id: string): boolean {
  return nodes.some((n) => n.key === id || (n.children ? inTopicTree(n.children, id) : false));
}

/**
 * Phase 408: a topic's line of parents, the top one first and the topic itself last; nothing for an
 * id that is not a topic. Pure.
 */
export function topicTrail(tree: TopicNode[], id: string): TopicNode[] {
  const byId = new Map(tree.map((t) => [t.id, t]));
  const trail: TopicNode[] = [];
  // A topic is listed once however the parents point, so a loop in them ends.
  for (let at = byId.get(id); at && !trail.includes(at); at = at.parentId ? byId.get(at.parentId) : undefined) trail.unshift(at);
  return trail;
}
