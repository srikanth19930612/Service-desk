import { db } from "@/lib/db";

export type TopicNode = { id: string; name: string; parentId: string | null; depth: number; path: string };

/** All topics flattened in tree order, with depth and a "Parent / Child" path. */
export async function loadTopicTree(): Promise<TopicNode[]> {
  const topics = await db.solutionTopic.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const byParent = new Map<string | null, typeof topics>();
  for (const t of topics) byParent.set(t.parentId, [...(byParent.get(t.parentId) ?? []), t]);
  const out: TopicNode[] = [];
  const walk = (parentId: string | null, depth: number, prefix: string) => {
    for (const t of byParent.get(parentId) ?? []) {
      const path = prefix ? `${prefix} / ${t.name}` : t.name;
      out.push({ id: t.id, name: t.name, parentId: t.parentId, depth, path });
      if (depth < 10) walk(t.id, depth + 1, path);
    }
  };
  walk(null, 0, "");
  return out;
}

/** A topic and all topics below it (for filtering). */
export function withDescendants(tree: TopicNode[], id: string) {
  const ids = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of tree) {
      if (t.parentId && ids.has(t.parentId) && !ids.has(t.id)) {
        ids.add(t.id);
        grew = true;
      }
    }
  }
  return [...ids];
}
